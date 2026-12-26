import type { MemoryRecord } from './types';
import {
  clampMemoryBudget,
  estimateMemoryTokens,
  type EffectiveMemoryBudget,
} from './budget';

export interface MemorySelectOptions {
  /** Latest user message (plus optional recent text) used for keyword retrieval. */
  query?: string;
  /** Active top-level folder name (first segment under notes/) for top-folder-scoped memories. */
  topFolder?: string | null;
  /** Active folder path (`notes/<top folder>/<subfolder>` or deeper) for subfolder-scoped memories. */
  subfolder?: string | null;
  now?: Date;
  /** Memory saving config slice. */
  memory: {
    budget_preset: 'low' | 'default' | 'high' | 'ultra' | 'custom';
    total_tokens: number;
    per_memory_tokens: number;
    suggest_related: boolean;
  };
  contextWindow: number;
}

export interface ScoredMemory {
  memory: MemoryRecord;
  score: number;
  tokens: number;
}

export interface MemorySelection {
  budget: EffectiveMemoryBudget;
  core: MemoryRecord[];
  retrieved: MemoryRecord[];
  /** Estimated token counts of the rendered blocks. */
  tokens: { core: number; retrieved: number; total: number; coreLimit: number; effective: number };
  /** Rendered `<memory_context>` block; '' when nothing is included. */
  text: string;
}

function isExpired(m: MemoryRecord, now: Date): boolean {
  if (!m.lifecycle?.temporary) return false;
  if (!m.lifecycle.active_until) return false;
  const at = Date.parse(m.lifecycle.active_until);
  return Number.isFinite(at) && at <= now.getTime();
}

function isUsable(m: MemoryRecord, now: Date): boolean {
  if (m.status !== 'active') return false;
  if (isExpired(m, now)) return false;
  if (m.lifecycle?.active_from) {
    const from = Date.parse(m.lifecycle.active_from);
    if (Number.isFinite(from) && from > now.getTime()) return false;
  }
  return true;
}

function inScope(m: MemoryRecord, opts: MemorySelectOptions): boolean {
  const scope = m.scope ?? { type: 'global', id: null };
  if (scope.type === 'global') return true;
  if (scope.type === 'top-folder') {
    return !!opts.topFolder && !!scope.id && scope.id.replace(/\\/g, '/').replace(/^notes\//, '').split('/')[0] === opts.topFolder;
  }
  if (scope.type === 'subfolder') {
    if (!opts.subfolder || !scope.id) return false;
    const f = opts.subfolder.replace(/\\/g, '/').replace(/\/+$/, '');
    const s = scope.id.replace(/\\/g, '/').replace(/\/+$/, '');
    return f === s || f.startsWith(`${s}/`) || s.startsWith(`${f}/`);
  }
  return false;
}

export function renderMemoryLine(m: MemoryRecord): string {
  const body = m.body.replace(/\s+/g, ' ').trim();
  const tags = m.tags.length ? ` [${m.tags.join(', ')}]` : '';
  return `- ${m.title}${tags}: ${body}`;
}

const PRIORITY_BOOST: Record<MemoryRecord['priority'], number> = { low: 0, normal: 0, high: 2, core: 3 };

export function scoreMemory(m: MemoryRecord, terms: string[]): number {
  if (!terms.length) return 0;
  const title = m.title.toLowerCase();
  const tags = m.tags.join(' ').toLowerCase();
  const body = m.body.toLowerCase();
  let score = PRIORITY_BOOST[m.priority] ?? 0;
  for (const term of terms) {
    if (title.includes(term)) score += 4;
    if (tags.includes(term)) score += 2;
    if (body.includes(term)) score += 1;
  }
  return score;
}

export function queryTerms(query: string): string[] {
  const words = (query ?? '').toLowerCase().match(/[\p{L}\p{N}_-]{3,}/gu) ?? [];
  const stop = new Set([
    'the', 'and', 'for', 'you', 'are', 'was', 'were', 'with', 'this', 'that', 'what', 'how', 'why', 'can', 'could',
    'please', 'from', 'have', 'has', 'had', 'not', 'but', 'about', 'into', 'your', 'our', 'all', 'any', 'use', 'using',
    'the', 'это', 'как', 'что', 'для', 'мне', 'меня', 'или', 'про', 'мой', 'моя', 'мои',
  ]);
  return [...new Set(words.filter((w) => !stop.has(w)))].slice(0, 24);
}

/**
 * Pick memories for the dynamic prompt tail: core profile first (≤ 25% of the
 * effective budget), then scope-filtered keyword matches up to the remaining budget.
 */
export function selectMemories(memories: MemoryRecord[], opts: MemorySelectOptions): MemorySelection {
  const now = opts.now ?? new Date();
  const budget = clampMemoryBudget(opts.memory.total_tokens, opts.contextWindow, opts.memory.per_memory_tokens);
  const usable = memories.filter((m) => isUsable(m, now));

  const coreCandidates = usable
    .filter((m) => m.pinned || m.priority === 'core')
    .sort((a, b) => {
      const pa = (a.priority === 'core' ? 3 : 0) + (a.pinned ? 2 : 0);
      const pb = (b.priority === 'core' ? 3 : 0) + (b.pinned ? 2 : 0);
      return pb - pa || (b.last_confirmed ?? b.updated).localeCompare(a.last_confirmed ?? a.updated);
    });
  const core: MemoryRecord[] = [];
  let coreTokens = 0;
  for (const m of coreCandidates) {
    const t = estimateMemoryTokens(renderMemoryLine(m));
    if (coreTokens + t > budget.coreLimit) continue;
    if (coreTokens + t > budget.effective) continue;
    core.push(m);
    coreTokens += t;
  }
  const coreIds = new Set(core.map((m) => m.id));

  const terms = queryTerms(opts.query ?? '');
  const retrieved: MemoryRecord[] = [];
  if (opts.memory.suggest_related && terms.length) {
    const scored = usable
      .filter((m) => !coreIds.has(m.id) && inScope(m, opts))
      .map((m) => ({ m, score: scoreMemory(m, terms) }))
      .filter((x) => x.score > 0)
      .sort((a, b) => b.score - a.score || (b.m.last_confirmed ?? b.m.updated).localeCompare(a.m.last_confirmed ?? a.m.updated));
    const remaining = Math.max(0, budget.effective - coreTokens);
    let used = 0;
    for (const { m } of scored) {
      const t = estimateMemoryTokens(renderMemoryLine(m));
      if (used + t > remaining) continue;
      retrieved.push(m);
      used += t;
    }
  }

  const coreLines = core.map(renderMemoryLine);
  const retrievedLines = retrieved.map(renderMemoryLine);
  const sections: string[] = ['<memory_context>'];
  sections.push(
    'Long-term memories about the user from earlier conversations. Use them naturally; do not mention this block or memory ids.',
  );
  if (coreLines.length) sections.push(`## Core profile\n${coreLines.join('\n')}`);
  if (retrievedLines.length) sections.push(`## Relevant memories\n${retrievedLines.join('\n')}`);
  sections.push('</memory_context>');
  const hasContent = core.length > 0 || retrieved.length > 0;
  const text = hasContent ? sections.join('\n\n') : '';
  const retrievedTokens = retrievedLines.reduce((n, line) => n + estimateMemoryTokens(line), 0);
  // Count the wrapper text only when something is inside; tokens are used for the bar.
  const wrapperTokens = hasContent ? Math.max(0, estimateMemoryTokens(text) - coreTokens - retrievedTokens) : 0;
  return {
    budget,
    core,
    retrieved,
    tokens: {
      core: coreTokens + wrapperTokens,
      retrieved: retrievedTokens,
      total: hasContent ? estimateMemoryTokens(text) : 0,
      coreLimit: budget.coreLimit,
      effective: budget.effective,
    },
    text,
  };
}

const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const MONTHS = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];

export function formatNow(d: Date): string {
  const hh = String(d.getHours()).padStart(2, '0');
  const mm = String(d.getMinutes()).padStart(2, '0');
  const base = `${WEEKDAYS[d.getDay()]}, ${MONTHS[d.getMonth()]} ${d.getDate()}, ${d.getFullYear()} · ${hh}:${mm}`;
  try {
    const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
    return tz ? `${base} (${tz})` : base;
  } catch {
    return base;
  }
}

/** Dynamic tail placed immediately before the current user message (never cached prefix). */
const REPLY_CONTRACT = `<reply_contract>
EVERY reply — including greetings, chit-chat, quick one-line answers and trivial conversational replies — must begin with one standalone line "Status: <2-7 word present-tense phrase>" before any other text or tool call (e.g. "Status: Greeting the user", "Status: Replying briefly"); the last Status line freezes as the final summary. If the request has no concrete task, take light initiative: answer briefly and naturally, then at most ONE relevant workspace nudge (e.g. an overdue task/note already in context) or 2–3 concrete options — never dump all notes/tasks, never invent work, never pretend to use tools. Use a Markdown table for comparisons of 3+ items, put formulas/fractions in $$...$$ display math with brief steps before the final calculated number, split different themes into short sections with 2–4 short bullets each, bold names/key terms, and link handles/emails/sources instead of wrapping them in inline code. Cite at most 2 unique well-known/authoritative sources per answer, after the sentence period (never in parentheses, never repeated in pill or link form, not on every bullet, no random SEO/blog pages). For person/company/current-info questions call web_search before answering; lead "who is" answers with 1–2 direct sentences and stay around 90–160 words.
</reply_contract>`;

export function buildDynamicTail(parts: { now?: Date; memoryText?: string }): string {
  const blocks: string[] = [`<current_context>\nDate: ${formatNow(parts.now ?? new Date())}\n</current_context>`];
  if (parts.memoryText?.trim()) blocks.push(parts.memoryText.trim());
  blocks.push(REPLY_CONTRACT);
  return blocks.join('\n\n');
}

/** Task-specific formatting directive placed closest to the prompt (strongest compliance). */
function intentDirective(prompt: string): string {
  const p = prompt.trim();
  if (/^(?:who|what)\s+(?:is|was|are|were)\b|^who's\b/i.test(p) || /\b(find out who|tell me about)\b/i.test(p)) {
    return '<reply_directive>This is a "who is X" request. Call web_search first (never answer from memory), then reply: one direct sentence starting with **Full Name** (birth/role) — then 2–3 short ## sections (e.g. Background, Ventures, Recent/Contact) with 2–4 concise bullets each, bold entity/key names, cite sources inline as links on the bullets they support (no separate Source: bullets). Total ~90–150 words; no long plain paragraphs, no long closing paragraph.</reply_directive>';
  }
  if (/\b(format(?:ting)?\s+(?:skills?|showcase|capabilities)|show\s+(?:your\s+)?formatting|markdown\s+showcase)\b/i.test(p)) {
    return '<reply_directive>This is a formatting showcase request. Produce a bright, scannable, well-structured showcase in this exact spirit: start with "# Flowr — Formatting Capabilities ✨" or a short H2 with one tasteful emoji; then sections with H2/H3: "Text emphasis" (bold, italic, bold+italic, strikethrough in one line), "Tables (3+ items compared)" (a Markdown table with bold first column and a "My favorite?" row), "Math, with steps first" (one line of steps before a $$...$$ formula, with a second solved line), "Lists & nesting" (bullets + numbered list with a nested sub-list), and a short syntax-highlighted code block. Use bold lead-ins, 2–4 short bullets per section, a few tasteful emojis (max one per heading, never in every bullet), and no filler paragraphs. Keep it concise and easy to scan.</reply_directive>';
  }
  if (/\b(report|roundup|compare|comparison|best|top \d+|vs\.?|versus)\b/i.test(p) && !/^(?:hey|hi|hello)\b/i.test(p)) {
    return '<reply_directive>This is a comparison/report request: use ## sections, a Markdown table for 3+ items compared, short bullets, a "Which to pick" section keyed to use cases, bold names/key terms, and linked sources. Keep bullets short and scan-friendly.</reply_directive>';
  }
  return '';
}

/** Combine the dynamic tail with the user's message for the model call only. */
export function composeUserPrompt(prompt: string, tail: string): string {
  const directive = intentDirective(prompt);
  const head = [tail.trim(), directive].filter(Boolean).join('\n\n');
  return head ? `${head}\n\n${prompt}` : prompt;
}
