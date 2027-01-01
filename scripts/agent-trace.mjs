#!/usr/bin/env node
/**
 * Flowr agent trace report — reads chat .md transcripts and prints the numbers that matter for
 * agent stability / token-efficiency work: replies, wall time, tool calls (by name, failed ones),
 * fresh vs cached tokens, context window, plan progress, writes to disk, leaked tool markup and
 * loop-guard notes.
 *
 * Pure ESM, zero dependencies — runs on any Node >= 18.
 *
 *   node scripts/agent-trace.mjs <chat.md | vault/chats dir> [...more] [--json] [--last N]
 *
 * The chat .md is the source of truth (comments: `<!-- tool: {...} -->`, `<!-- turn: {...} -->`).
 */

import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

/** Native tool-call markup leaking into assistant text (DeepSeek DSML, generic XML, Hermes/OpenAI-ish). */
const MARKUP_PATTERNS = [
  /<｜DSML｜/,
  /<\/?function=/,
  /<function_call>/,
  /<\/?tool_call>/,
  /<｜tool▁calls｜>/,
  /<｜tool_call▁/,
];

/** Tools that change state on disk/vault (a run that only reads looks like work but writes nothing). */
const WRITE_TOOL_RE =
  /^(write_file|edit_file|create_|update_|delete_|add_|arrange_|connect_|set_design_page_op|edit_design_pages|export_|import_|convert_markdown|vault_tidy|flowr_repair|attach_asset|copy_asset)/;

/** State-ish tools that are not disk writes. */
const WRITE_EXCLUDE = new Set(['update_plan']);

const GUARD_NOTE_PATTERNS = [/^Plan reminder:/, /^Budget warning:/, /cycle/i, /repeated/i];

/** Split `---\nkey: value\n---` frontmatter from the body. Values stay raw strings. */
export function splitFrontmatter(markdown) {
  const text = markdown.replace(/\r\n/g, '\n');
  if (!text.startsWith('---\n')) return { meta: {}, body: text };
  const end = text.indexOf('\n---\n', 4);
  if (end < 0) return { meta: {}, body: text };
  const meta = {};
  for (const line of text.slice(4, end).split('\n')) {
    const m = /^([A-Za-z0-9_]+):\s?(.*)$/.exec(line);
    if (!m) continue;
    let v = m[2].trim();
    if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) {
      try {
        v = JSON.parse(v.startsWith('"') ? v : `"${v.slice(1, -1).replace(/"/g, '\\"')}"`);
      } catch {
        v = v.slice(1, -1);
      }
    }
    meta[m[1]] = v;
  }
  return { meta, body: text.slice(end + 5) };
}

/** Parse the markdown body into turns: role, text, tool logs (parsed JSON when possible), turn meta. */
export function parseTurns(body) {
  const turns = [];
  let cur = null;
  const flush = () => {
    if (!cur) return;
    cur.content = cur.content.trim();
    turns.push(cur);
    cur = null;
  };
  for (const rawLine of body.split('\n')) {
    const trimmed = rawLine.trim();
    if (trimmed === '## User') {
      flush();
      cur = { role: 'user', content: '', tools: [], meta: null };
      continue;
    }
    if (trimmed === '## Flowr') {
      flush();
      cur = { role: 'assistant', content: '', tools: [], meta: null };
      continue;
    }
    if (!cur) continue;
    const toolM = /^<!--\s*tool:\s*(.*?)\s*-->$/.exec(trimmed);
    if (toolM) {
      let entry = null;
      try {
        const j = JSON.parse(toolM[1]);
        if (j && typeof j === 'object' && !Array.isArray(j)) entry = j;
      } catch {
        /* legacy `name {args} → ok` line */
        const legacy = /^(\S+)\s*(\{.*\})?\s*→\s*(ok|fail|error)/.exec(toolM[1]);
        if (legacy) entry = { name: legacy[1], ok: legacy[3] === 'ok', args: legacy[2] ? undefined : undefined, legacy: toolM[1] };
      }
      cur.tools.push(entry ?? { name: `(unparsed) ${toolM[1].slice(0, 60)}`, ok: false, args: undefined });
      continue;
    }
    const metaM = /^<!--\s*turn:\s*(.*?)\s*-->$/.exec(trimmed);
    if (metaM) {
      try {
        const j = JSON.parse(metaM[1]);
        if (j && typeof j === 'object' && !Array.isArray(j)) cur.meta = j;
      } catch {
        /* ignore malformed meta */
      }
      continue;
    }
    if (trimmed.startsWith('<!--') && trimmed.endsWith('-->')) continue;
    cur.content += `${rawLine}\n`;
  }
  flush();
  return turns;
}

function targetOf(tool) {
  const a = tool.args && typeof tool.args === 'object' ? tool.args : {};
  for (const key of ['path', 'file_path', 'file', 'canvas', 'page', 'title', 'name', 'note']) {
    const v = a[key];
    if (typeof v === 'string' && v.trim()) return v.trim();
  }
  if (typeof a.command === 'string' && a.command.trim()) return a.command.trim().split('\n')[0].slice(0, 80);
  return '';
}

function hasMarkupLeak(text) {
  return MARKUP_PATTERNS.some((re) => re.test(text));
}

/** Build the report for one chat file's markdown. */
export function parseTrace(markdown, fileName = '') {
  const { meta, body } = splitFrontmatter(markdown);
  const turns = parseTurns(body);
  const replies = turns.filter((t) => t.role === 'assistant');

  const byName = new Map();
  let toolCalls = 0;
  let failed = 0;
  const failedCalls = [];
  const writes = [];
  let guardNotes = 0;
  let markupLeaks = 0;
  const leakReplies = [];
  const errors = [];
  let durationMs = 0;
  let fresh = 0;
  let cached = 0;
  let promptTokens = 0;
  let completionTokens = 0;
  let contextWindow = 0;
  let stopped = 0;
  let plan = null;
  let commentary = 0;
  let reasoningChars = 0;
  let userTurns = 0;
  let hiddenUserTurns = 0;

  turns.forEach((t) => {
    if (t.role === 'user') {
      userTurns++;
      if (t.meta && t.meta.hidden === true) hiddenUserTurns++;
      return;
    }
    const m = t.meta || {};
    if (typeof m.durationMs === 'number' && m.durationMs > 0) durationMs += m.durationMs;
    if (m.tokens && typeof m.tokens === 'object') {
      if (typeof m.tokens.promptTokens === 'number') promptTokens += m.tokens.promptTokens;
      if (typeof m.tokens.completionTokens === 'number') completionTokens += m.tokens.completionTokens;
    }
    if (m.turnTokens && typeof m.turnTokens === 'object') {
      if (typeof m.turnTokens.fresh === 'number') fresh += m.turnTokens.fresh;
      if (typeof m.turnTokens.cached === 'number') cached += m.turnTokens.cached;
    }
    if (typeof m.contextWindow === 'number' && m.contextWindow > contextWindow) contextWindow = m.contextWindow;
    if (m.stopped === true) stopped++;
    if (m.plan && Array.isArray(m.plan.steps)) plan = m.plan;
    if (Array.isArray(m.commentary)) commentary += m.commentary.length;
    if (typeof m.reasoning === 'string') reasoningChars += m.reasoning.length;
    if (m.error && typeof m.error === 'object' && !m.errorDismissed) errors.push(m.error.message || m.error.kind || 'error');

    for (const tool of t.tools) {
      toolCalls++;
      const name = String(tool.name || '(unknown)');
      byName.set(name, (byName.get(name) || 0) + 1);
      if (tool.ok === false) {
        failed++;
        failedCalls.push({ name, target: targetOf(tool) });
      }
      if (tool.ok !== false && !WRITE_EXCLUDE.has(name) && WRITE_TOOL_RE.test(name)) writes.push({ name, target: targetOf(tool) });
      if (tool.ok !== false && typeof tool.detail === 'string') {
        // Guard notes ride on the first line of the tool result ("Plan reminder:…", "Budget warning:…").
        for (const re of GUARD_NOTE_PATTERNS) if (re.test(tool.detail)) { guardNotes++; break; }
      }
    }

    if (hasMarkupLeak(t.content)) {
      markupLeaks++;
      leakReplies.push(replies.indexOf(t));
    }
  });

  const planCounts = plan
    ? {
        total: plan.steps.length,
        done: plan.steps.filter((s) => s.status === 'done').length,
        skipped: plan.steps.filter((s) => s.status === 'skipped').length,
        inProgress: plan.steps.filter((s) => s.status === 'in_progress').length,
        pending: plan.steps.filter((s) => s.status === 'pending').length,
      }
    : null;

  const lastReply = replies.length ? replies[replies.length - 1] : null;
  return {
    file: fileName,
    id: meta.id || '',
    title: meta.title || '',
    model: meta.model || '',
    sessionMode: meta.session_mode || '',
    channel: meta.channel || '',
    created: meta.created || '',
    updated: meta.updated || '',
    userTurns,
    hiddenUserTurns,
    replies: replies.length,
    durationMs,
    tools: {
      calls: toolCalls,
      failed,
      failedCalls,
      byName: Object.fromEntries([...byName.entries()].sort((a, b) => b[1] - a[1])),
    },
    tokens: { fresh, cached, promptTokens, completionTokens, contextWindow },
    tokensPerToolCall: toolCalls > 0 ? Math.round(fresh / toolCalls) : null,
    plan: planCounts,
    writes,
    guardNotes,
    markupLeaks,
    leakReplies,
    stopped,
    errors,
    commentary,
    reasoningChars,
    finalReplyEmpty: lastReply ? lastReply.content.length === 0 : null,
  };
}

function fmtNum(n) {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(2)}M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(1)}k`;
  return String(n);
}

function fmtMs(ms) {
  if (!ms) return '0s';
  if (ms < 1000) return `${ms}ms`;
  const s = ms / 1000;
  return s >= 60 ? `${Math.floor(s / 60)}m${Math.round(s % 60)}s` : `${s.toFixed(1)}s`;
}

/** Plain-text report for one parseTrace() result. */
export function renderReport(r) {
  const head = [r.title || r.file || '(untitled)', r.sessionMode ? `· ${r.sessionMode}` : '', r.model ? `· ${r.model}` : '', r.created ? `· ${String(r.created).slice(0, 16).replace('T', ' ')}` : '']
    .filter(Boolean)
    .join(' ');
  const lines = [head];
  lines.push(`  replies ${r.replies} · wall ${fmtMs(r.durationMs)} · tool calls ${r.tools.calls} (failed ${r.tools.failed})`);
  lines.push(
    `  tokens: fresh ${fmtNum(r.tokens.fresh)} + cached ${fmtNum(r.tokens.cached)} = ${fmtNum(r.tokens.fresh + r.tokens.cached)}` +
      (r.tokens.contextWindow ? ` · context window ${fmtNum(r.tokens.contextWindow)}` : '') +
      (r.tokensPerToolCall !== null ? ` · fresh/tool-call ${fmtNum(r.tokensPerToolCall)}` : ''),
  );
  if (r.plan) lines.push(`  plan: ${r.plan.done}/${r.plan.total} done${r.plan.skipped ? ` · ${r.plan.skipped} skipped` : ''}${r.plan.inProgress ? ` · ${r.plan.inProgress} in progress` : ''}`);
  else lines.push('  plan: none recorded');
  lines.push(`  writes: ${r.writes.length ? r.writes.map((w) => `${w.name}${w.target ? ` ${w.target}` : ''}`).join(', ') : 'none'}`);
  if (r.tools.calls) lines.push(`  tools: ${Object.entries(r.tools.byName).map(([n, c]) => `${n} ${c}`).join(' · ')}`);
  if (r.tools.failedCalls.length) lines.push(`  failed: ${r.tools.failedCalls.slice(0, 8).map((f) => `${f.name}${f.target ? ` ${f.target}` : ''}`).join(', ')}${r.tools.failedCalls.length > 8 ? ` … +${r.tools.failedCalls.length - 8}` : ''}`);
  lines.push(`  leaks: markup ${r.markupLeaks}${r.markupLeaks ? ` (replies ${r.leakReplies.join(', ')})` : ''} · guard notes ${r.guardNotes} · stopped ${r.stopped} · errors ${r.errors.length}`);
  if (r.finalReplyEmpty) lines.push('  ⚠ final reply is empty');
  return lines.join('\n');
}

function listChatFiles(arg) {
  const st = statSync(arg);
  if (st.isDirectory()) {
    return readdirSync(arg)
      .filter((f) => f.endsWith('.md'))
      .map((f) => join(arg, f));
  }
  return [arg];
}

function main(argv) {
  const args = [];
  let json = false;
  let last = 0;
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--json') json = true;
    else if (argv[i] === '--last') last = Number(argv[++i]) || 0;
    else args.push(argv[i]);
  }
  if (!args.length) {
    console.error('usage: node scripts/agent-trace.mjs <chat.md | chats dir> [...] [--json] [--last N]');
    process.exit(2);
  }
  const files = args.flatMap(listChatFiles);
  const reports = files.map((f) => parseTrace(readFileSync(f, 'utf8'), f));
  reports.sort((a, b) => String(b.updated).localeCompare(String(a.updated)));
  if (last > 0) reports.splice(last);
  if (json) {
    console.log(JSON.stringify(reports, null, 2));
    return;
  }
  for (const r of reports) console.log(renderReport(r) + '\n');
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main(process.argv.slice(2));