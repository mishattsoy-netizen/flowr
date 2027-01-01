#!/usr/bin/env node
/**
 * Flowr agent regression harness — one user-style Code-mode task, end to end, then a pass/fail
 * grade of its trace (the trace reader is scripts/agent-trace.mjs).
 *
 * What it does
 *   1. makes a fresh project copy (git worktree of the repo's HEAD, node_modules symlinked)
 *   2. starts a dev server against a QA vault (never the user's real vault)
 *   3. sends the prompt as a Code session with that project root, streaming SSE progress
 *   4. grades: no leaked tool markup, non-empty final answer, wall time / tool calls / fresh
 *      tokens within budget, plan complete when one was recorded, edits really landed (write
 *      calls + non-empty git status in the project copy)
 *
 * Nothing is deleted: the QA vault, chat and project copy stay for inspection.
 *
 *   node scripts/agent-regression.mjs --env-from ~/Documents/"Flowr vault mac"
 *   node scripts/agent-regression.mjs --prompt-file task.txt --env-from <vault> --model deepseek/deepseek-v4.1-flash-1214
 *
 * Options: --prompt <text> | --prompt-file <path>  (default: a built-in smoke task)
 *          --vault <dir> (default ~/Flowr-QA-Harness)   --project <dir> (default <repo>/../flowr-qa-project)
 *          --port <n> (default 3311)  --model <id>  --provider <name>  --effort <level>  --preset <light|default|max>
 *          --max-wall-s 900  --max-tool-calls 90  --max-fresh-tokens 800000  --no-writes  --keep-server  --json
 */

import { spawn, spawnSync } from 'node:child_process';
import { copyFileSync, existsSync, readFileSync, rmSync, symlinkSync } from 'node:fs';
import { homedir } from 'node:os';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseTrace, renderReport } from './agent-trace.mjs';

const DEFAULTS = {
  port: 3311,
  model: 'deepseek/deepseek-v4.1-flash-1214',
  provider: 'openrouter',
  effort: 'high',
  preset: 'default',
  maxWallS: 900,
  maxToolCalls: 90,
  maxFreshTokens: 800_000,
};

export const SMOKE_PROMPT = `You're in {project} — Flowr Local.

Small task: add a unit test in src/lib/agent/toolLabels.test.ts for urlHost() — cover a normal URL with www and a path, and a non-URL. Run that test file afterwards and tell me the result.`;

/** Grade a finished run's trace. Pure — unit-tested with synthetic reports (scripts/agent-regression.test.mjs). */
export function gradeRun(report, opts = {}) {
  const maxWallMs = (opts.maxWallS ?? DEFAULTS.maxWallS) * 1000;
  const maxToolCalls = opts.maxToolCalls ?? DEFAULTS.maxToolCalls;
  const maxFresh = opts.maxFreshTokens ?? DEFAULTS.maxFreshTokens;
  const expectWrites = opts.expectWrites !== false;
  const changedFiles = opts.changedFiles ?? [];
  const plan = report.plan;
  const planOpen = plan ? plan.total - plan.done - plan.skipped : 0;
  const checks = [
    { name: 'no leaked tool markup', ok: report.markupLeaks === 0, detail: `${report.markupLeaks} leaked repl${report.markupLeaks === 1 ? 'y' : 'ies'}` },
    { name: 'final answer present', ok: report.finalReplyEmpty === false, detail: report.finalReplyEmpty === false ? 'non-empty' : 'empty or missing' },
    { name: 'wall time', ok: report.durationMs <= maxWallMs, detail: `${Math.round(report.durationMs / 1000)}s of ${Math.round(maxWallMs / 1000)}s` },
    { name: 'tool calls', ok: report.tools.calls <= maxToolCalls, detail: `${report.tools.calls} of ${maxToolCalls}` },
    { name: 'fresh tokens', ok: report.tokens.fresh <= maxFresh, detail: `${report.tokens.fresh} of ${maxFresh}` },
    { name: 'plan complete', ok: !plan || planOpen === 0, detail: plan ? `${plan.done}/${plan.total} done${plan.skipped ? `, ${plan.skipped} skipped` : ''}` : 'no plan recorded' },
    {
      name: 'edits landed',
      ok: !expectWrites || (report.writes.length > 0 && changedFiles.length > 0),
      detail: `${report.writes.length} write call${report.writes.length === 1 ? '' : 's'}, ${changedFiles.length} changed file${changedFiles.length === 1 ? '' : 's'}${expectWrites ? '' : ' (not required)'}`,
    },
  ];
  return { checks, pass: checks.every((c) => c.ok) };
}

// ── CLI plumbing ────────────────────────────────────────────────────────────

function parseArgs(argv) {
  const opt = {};
  const flags = new Set();
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (!a.startsWith('--')) continue;
    const key = a.slice(2);
    const next = argv[i + 1];
    if (next === undefined || next.startsWith('--')) flags.add(key);
    else {
      opt[key] = next;
      i++;
    }
  }
  return { opt, flags };
}

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

async function httpJson(method, url, body) {
  const res = await fetch(url, {
    method,
    headers: body === undefined ? undefined : { 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  let json = null;
  try {
    json = JSON.parse(text);
  } catch {
    /* non-JSON */
  }
  return { status: res.status, json, text };
}

async function waitForServer(base, ms) {
  const deadline = Date.now() + ms;
  while (Date.now() < deadline) {
    try {
      const r = await httpJson('GET', `${base}/api/vault`);
      if (r.status === 200) return true;
    } catch {
      /* not up yet */
    }
    await sleep(700);
  }
  return false;
}

function prepareProject(baseRepo, projectDir, log) {
  const git = (args) => spawnSync('git', args, { encoding: 'utf8' });
  if (existsSync(projectDir)) {
    git(['-C', baseRepo, 'worktree', 'remove', '--force', projectDir]);
    if (existsSync(projectDir)) rmSync(projectDir, { recursive: true, force: true });
  }
  const add = git(['-C', baseRepo, 'worktree', 'add', '--detach', projectDir, 'HEAD']);
  if (add.status !== 0) throw new Error(`git worktree add failed: ${add.stderr || add.stdout}`);
  git(['-C', baseRepo, 'worktree', 'prune']);
  const nm = path.join(baseRepo, 'node_modules');
  if (existsSync(nm)) {
    try {
      symlinkSync(nm, path.join(projectDir, 'node_modules'), process.platform === 'win32' ? 'junction' : 'dir');
    } catch {
      log('warning: could not symlink node_modules into the project copy — agent edits work, test runs may not');
    }
  }
  return projectDir;
}

function gitChangedFiles(projectDir) {
  const r = spawnSync('git', ['-C', projectDir, 'status', '--porcelain'], { encoding: 'utf8' });
  if (r.status !== 0) return [];
  return r.stdout
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean)
    .map((l) => l.replace(/^[A-Z?]+\s+/, ''));
}

function stopServer(child) {
  if (!child || child.exitCode !== null) return;
  if (process.platform === 'win32') {
    spawnSync('taskkill', ['/pid', String(child.pid), '/T', '/F'], { stdio: 'ignore' });
  } else {
    try {
      child.kill('SIGTERM');
    } catch {
      /* already gone */
    }
  }
}

async function streamChat(base, body, onEvent) {
  const res = await fetch(`${base}/api/ai/chat`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  if (!res.ok || !res.body) {
    const text = await res.text().catch(() => '');
    throw new Error(`chat request failed: HTTP ${res.status} ${text.slice(0, 300)}`);
  }
  const reader = res.body.getReader();
  const dec = new TextDecoder();
  let buf = '';
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    buf += dec.decode(value, { stream: true });
    let cut;
    while ((cut = buf.indexOf('\n\n')) >= 0) {
      const block = buf.slice(0, cut);
      buf = buf.slice(cut + 2);
      for (const line of block.split('\n')) {
        if (!line.startsWith('data:')) continue;
        const payload = line.slice(5).trim();
        if (!payload || payload === '[DONE]') continue;
        try {
          onEvent(JSON.parse(payload));
        } catch {
          /* ignore malformed frame */
        }
      }
    }
  }
}

async function main() {
  const { opt, flags } = parseArgs(process.argv.slice(2));
  const log = (...a) => console.log(...a);
  const baseRepo = process.cwd();
  const port = Number(opt.port) || DEFAULTS.port;
  const baseUrl = opt['base-url'] || `http://127.0.0.1:${port}`;
  const vaultDir = path.resolve(opt.vault || path.join(homedir(), 'Flowr-QA-Harness'));
  const projectDir = path.resolve(opt.project || path.join(path.dirname(baseRepo), 'flowr-qa-project'));
  const model = opt.model || DEFAULTS.model;
  const provider = opt.provider || DEFAULTS.provider;
  const effort = opt.effort || DEFAULTS.effort;
  const preset = opt.preset || DEFAULTS.preset;
  const maxWallS = Number(opt['max-wall-s']) || DEFAULTS.maxWallS;
  const maxToolCalls = Number(opt['max-tool-calls']) || DEFAULTS.maxToolCalls;
  const maxFreshTokens = Number(opt['max-fresh-tokens']) || DEFAULTS.maxFreshTokens;
  const expectWrites = !flags.has('no-writes');

  const prompt = opt['prompt-file']
    ? readFileSync(path.resolve(opt['prompt-file']), 'utf8').replace('{project}', projectDir)
    : (opt.prompt || SMOKE_PROMPT).replace('{project}', projectDir);

  // 1 — project copy
  if (!flags.has('reuse-project')) {
    log(`[setup] project copy → ${projectDir} (worktree of HEAD, main checkout untouched)`);
    prepareProject(baseRepo, projectDir, log);
  } else {
    log(`[setup] reusing project copy ${projectDir}`);
  }

  // 2 — dev server + QA vault
  let server = null;
  if (!flags.has('reuse-server')) {
    log(`[setup] dev server on :${port} against QA vault ${vaultDir}`);
    server = spawn(process.platform === 'win32' ? 'npx.cmd' : 'npx', ['next', 'dev', '-p', String(port)], {
      cwd: baseRepo,
      env: { ...process.env, FLOWR_VAULT: vaultDir, PORT: String(port) },
      stdio: ['ignore', 'ignore', 'pipe'],
      shell: process.platform === 'win32',
    });
    server.stderr?.on('data', (d) => {
      const s = String(d);
      if (/error/i.test(s)) log(`[server] ${s.trim().slice(0, 300)}`);
    });
    if (!(await waitForServer(baseUrl, 180_000))) {
      stopServer(server);
      throw new Error(`dev server did not answer on ${baseUrl} within 180s`);
    }
  }

  try {
    const info = await httpJson('GET', `${baseUrl}/api/vault`);
    const exists = info.json?.vault?.exists === true;
    if (!exists) {
      if (!opt['env-from']) {
        throw new Error('QA vault is empty and no --env-from <vault with .flowr/.env> was given (API keys are needed for a cloud model)');
      }
      const init = await httpJson('POST', `${baseUrl}/api/vault`, { action: 'init', path: vaultDir });
      if (init.status !== 200) throw new Error(`vault init failed: HTTP ${init.status} ${init.text.slice(0, 200)}`);
      log(`[setup] QA vault initialised at ${vaultDir}`);
    }
    const envFrom = opt['env-from'] ? path.resolve(opt['env-from']) : null;
    const qaEnv = path.join(vaultDir, '.flowr', '.env');
    if (envFrom && existsSync(path.join(envFrom, '.flowr', '.env'))) {
      copyFileSync(path.join(envFrom, '.flowr', '.env'), qaEnv);
      log(`[setup] copied .flowr/.env from ${envFrom}`);
    } else if (!existsSync(qaEnv)) {
      throw new Error(`no API keys in ${qaEnv} — pass --env-from <vault>`);
    }
    const cfgPut = await httpJson('PUT', `${baseUrl}/api/local/config`, { model: { provider, model, effort } });
    if (cfgPut.status !== 200) log(`[setup] model config PUT returned HTTP ${cfgPut.status} (continuing — request body carries model/provider)`);

    // 3 — the run
    log(`[run] prompt (${prompt.length} chars) · model ${provider}/${model} effort ${effort} · preset ${preset}`);
    const started = Date.now();
    let chatPath = null;
    let chatId = null;
    const counts = {};
    await streamChat(
      baseUrl,
      {
        prompt,
        sessionMode: 'code',
        projectRoot: projectDir,
        provider,
        model,
        effort,
        agentPreset: preset,
        approvalMode: 'auto',
      },
      (ev) => {
        counts[ev.type] = (counts[ev.type] || 0) + 1;
        const t = (Date.now() - started) / 1000;
        if (ev.type === 'session') chatId = ev.chatId;
        else if (ev.type === 'status' && ev.label) log(`[${t.toFixed(0).padStart(4)}s] status: ${ev.label}`);
        else if (ev.type === 'tool_call') log(`[${t.toFixed(0).padStart(4)}s] tool_call ${ev.name}`);
        else if (ev.type === 'error') log(`[${t.toFixed(0).padStart(4)}s] error frame: ${JSON.stringify(ev).slice(0, 240)}`);
        else if (ev.type === 'done') {
          chatId = ev.chatId ?? chatId;
          chatPath = ev.chatPath ?? null;
          log(`[${t.toFixed(0).padStart(4)}s] done (chat ${chatId}, path ${chatPath})`);
        }
      },
    );

    // 4 — grade
    if (!chatPath) throw new Error('the run finished without a chat path — nothing to grade');
    const chatFile = path.isAbsolute(chatPath) ? chatPath : path.join(vaultDir, chatPath);
    const report = parseTrace(readFileSync(chatFile, 'utf8'), chatFile);
    const changedFiles = gitChangedFiles(projectDir);
    const grade = gradeRun(report, { maxWallS, maxToolCalls, maxFreshTokens, expectWrites, changedFiles });

    if (flags.has('json')) {
      console.log(JSON.stringify({ prompt, projectDir, vaultDir, chatId, chatFile, changedFiles, report, grade }, null, 2));
    } else {
      console.log('\n' + renderReport(report));
      console.log(`\nchanged files in the project copy: ${changedFiles.length ? changedFiles.join(', ') : 'none'}`);
      for (const c of grade.checks) console.log(`  ${c.ok ? 'PASS' : 'FAIL'}  ${c.name} — ${c.detail}`);
      console.log(`\n${grade.pass ? 'RESULT: PASS' : 'RESULT: FAIL'}`);
      console.log(`kept for inspection: chat ${chatFile}\n  vault ${vaultDir}\n  project copy ${projectDir}`);
    }
    process.exitCode = grade.pass ? 0 : 1;
  } finally {
    if (server && !flags.has('keep-server')) stopServer(server);
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url))) {
  main().catch((err) => {
    console.error(`harness error: ${err instanceof Error ? err.message : String(err)}`);
    process.exit(2);
  });
}
