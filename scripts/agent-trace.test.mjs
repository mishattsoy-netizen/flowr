import { describe, expect, it } from 'vitest';
import { parseTrace, renderReport, splitFrontmatter } from './agent-trace.mjs';

const SAMPLE = `---
id: k_test
title: Fix a test
model: OpenRouter · deepseek/deepseek-v4.1-flash-1214
session_mode: code
created: 2027-01-01T10:00:00.000Z
updated: 2027-01-01T10:01:00.000Z
---

## User

fix the failing test

<!-- turn: {"at":1798800000000} -->

## Flowr

Let me read the file first.

<!-- tool: {"name":"read_file","ok":true,"args":{"path":"src/a.ts"},"detail":"export const a = 1"} -->
<!-- tool: {"name":"edit_file","ok":true,"args":{"path":"src/a.ts"},"detail":"Edited src/a.ts"} -->
<!-- tool: {"name":"run_command","ok":false,"args":{"command":"npm test"},"detail":"exit 1"} -->
<!-- tool: {"name":"update_plan","ok":true,"args":{"steps":[{"step":"read","status":"done"},{"step":"fix","status":"in_progress"}]},"detail":"Plan updated"} -->

Done — fixed the failing test.

<!-- turn: {"at":1798800600000,"durationMs":60000,"tokens":{"promptTokens":12000,"completionTokens":300,"cachedPromptTokens":8000},"turnTokens":{"fresh":4300,"cached":8000},"contextWindow":1048576,"finalStatus":"Fixed the test","plan":{"steps":[{"step":"read","status":"done"},{"step":"fix","status":"done"}]},"commentary":["Let me read the file first."],"reasoning":"I should read the file."} -->

## User

thanks

<!-- turn: {"at":1798800700000,"hidden":true} -->

## Flowr

You're welcome!

<｜DSML｜ calls>
<｜DSML｜ invoke name="run_command">

<!-- turn: {"at":1798800800000,"durationMs":5000,"turnTokens":{"fresh":1000,"cached":2000},"stopped":true} -->
`;

describe('splitFrontmatter', () => {
  it('reads simple key: value lines and keeps the body', () => {
    const { meta, body } = splitFrontmatter(SAMPLE);
    expect(meta.id).toBe('k_test');
    expect(meta.title).toBe('Fix a test');
    expect(meta.session_mode).toBe('code');
    expect(body.startsWith('\n## User')).toBe(true);
  });

  it('returns the text untouched without frontmatter', () => {
    const { meta, body } = splitFrontmatter('## User\n\nhi');
    expect(meta).toEqual({});
    expect(body).toBe('## User\n\nhi');
  });
});

describe('parseTrace', () => {
  const r = parseTrace(SAMPLE, 'chat.md');

  it('counts turns, replies and wall time', () => {
    expect(r.userTurns).toBe(2);
    expect(r.hiddenUserTurns).toBe(1);
    expect(r.replies).toBe(2);
    expect(r.durationMs).toBe(65000);
    expect(r.stopped).toBe(1);
  });

  it('summarises tool calls, failures and writes', () => {
    expect(r.tools.calls).toBe(4);
    expect(r.tools.failed).toBe(1);
    expect(r.tools.failedCalls[0]).toEqual({ name: 'run_command', target: 'npm test' });
    expect(r.tools.byName).toEqual({ read_file: 1, edit_file: 1, run_command: 1, update_plan: 1 });
    expect(r.writes).toEqual([{ name: 'edit_file', target: 'src/a.ts' }]);
  });

  it('adds fresh and cached tokens separately and counts fresh per tool call', () => {
    expect(r.tokens.fresh).toBe(5300);
    expect(r.tokens.cached).toBe(10000);
    expect(r.tokens.contextWindow).toBe(1048576);
    expect(r.tokensPerToolCall).toBe(1325);
  });

  it('keeps the last plan state and flags leaked tool markup', () => {
    expect(r.plan).toEqual({ total: 2, done: 2, skipped: 0, inProgress: 0, pending: 0 });
    expect(r.markupLeaks).toBe(1);
    expect(r.leakReplies).toEqual([1]);
    expect(r.finalReplyEmpty).toBe(false);
  });

  it('reports zeroes for a chat without tools', () => {
    const plain = parseTrace('---\nid: k_1\ntitle: hi\n---\n\n## User\n\nhey\n\n## Flowr\n\nHey!\n');
    expect(plain.tools.calls).toBe(0);
    expect(plain.tokensPerToolCall).toBeNull();
    expect(plain.plan).toBeNull();
    expect(plain.writes).toEqual([]);
  });
});

describe('renderReport', () => {
  it('prints the headline numbers in plain text', () => {
    const text = renderReport(parseTrace(SAMPLE, 'chat.md'));
    expect(text).toContain('Fix a test · code');
    expect(text).toContain('tool calls 4 (failed 1)');
    expect(text).toContain('fresh 5.3k + cached 10.0k');
    expect(text).toContain('plan: 2/2 done');
    expect(text).toContain('edit_file src/a.ts');
    expect(text).toContain('markup 1');
  });
});