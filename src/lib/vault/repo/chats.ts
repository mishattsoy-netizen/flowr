import * as nodeFs from 'node:fs/promises';
import * as nodePath from 'node:path';
import { z } from 'zod';
import { parseMd, serializeMd } from '../frontmatter';
import { newId, slugify } from '../schemas';
import { docFromFile } from '../index';
import { fileExists, nowIso, readText, relBasename, relDirname, type RepoContext } from './util';
import type { AppendTurnInput, ChatEntity, ChatSummary } from './types';

import { CHAT_SUMMARY_MARKER, formatChatTurns, formatTurnMeta, parseChatTurns, type ReplyVariant, type TurnMeta } from '@/lib/chat/transcript';
import { chatErrorPending, chatNeedsInput } from '@/lib/chat/pendingInput';
import { cleanupOrphanAttachments } from '@/lib/vault/attachments';
import { formatToolCardComment, isValidToolCardRecord, parseToolCardLine, type ToolCardRecord } from '@/lib/chat/toolCards';

export { CHAT_SUMMARY_MARKER };

const LooseFrontmatter = z.object({}).passthrough();
type Loose = Record<string, unknown>;

function indexChat(ctx: RepoContext, rel: string, raw: string): void {
  try {
    const doc = docFromFile(rel, raw, Date.now());
    if (doc) ctx.index.upsertDoc(doc);
  } catch {
    // written; rebuild will flag as broken
  }
}

const str = (v: unknown): string | undefined => (typeof v === 'string' && v.length ? v : undefined);

export function chatsOps(ctx: RepoContext) {
  function toSummary(data: Loose, pathRel: string, body: string): ChatEntity {
    return {
      id: str(data.id) ?? `chat:${pathRel}`,
      title: str(data.title) ?? relBasename(pathRel).replace(/\.md$/, ''),
      model: str(data.model),
      ...(str(data.model_provider) ? { model_provider: str(data.model_provider) } : {}),
      ...(str(data.model_id) ? { model_id: str(data.model_id) } : {}),
      ...(str(data.channel) ? { channel: str(data.channel) } : {}),
      session_mode: data.session_mode === 'code' ? 'code' : 'chat',
      ...(str(data.project_root) ? { project_root: str(data.project_root) } : {}),
      ...(str(data.project_name) ? { project_name: str(data.project_name) } : {}),
      ...(data.branched_from && typeof data.branched_from === 'object' && !Array.isArray(data.branched_from)
        ? { branched_from: data.branched_from as { chatId: string; title: string; turnIndex: number } }
        : {}),
      created: str(data.created) ?? '',
      updated: str(data.updated) ?? '',
      favorite: typeof data.favorite === 'boolean' ? data.favorite : undefined,
      archived: typeof data.archived === 'boolean' ? data.archived : undefined,
      path: pathRel,
      body,
      ...(str(data.summary) ? { summary: str(data.summary) } : {}),
      ...(typeof data.summary_covers === 'number' ? { summary_covers: data.summary_covers } : {}),
      ...(typeof data.summary_tokens_before === 'number' ? { tokensBefore: data.summary_tokens_before } : {}),
      ...(typeof data.summary_tokens_after === 'number' ? { tokensAfter: data.summary_tokens_after } : {}),
    };
  }

  async function readChat(pathRel: string): Promise<ChatEntity> {
    const raw = await readText(ctx, pathRel);
    if (raw === null) throw new Error(`chat not found: ${pathRel}`);
    const { data, body } = parseMd(raw, LooseFrontmatter, pathRel);
    return toSummary(data as Loose, pathRel, body);
  }

  async function findChatPath(id: string): Promise<string | null> {
    return ctx.index.listDocs('chat').find((d) => d.id === id && !d.broken)?.path ?? null;
  }

  async function listChats(): Promise<ChatSummary[]> {
    const out: ChatSummary[] = [];
    for (const d of ctx.index.listDocs('chat')) {
      if (d.broken) continue;
      try {
        const { body, ...summary } = await readChat(d.path);
        out.push({
          ...summary,
          ...(chatNeedsInput(body) ? { needs_input: true } : {}),
          ...(chatErrorPending(body) ? { error_pending: true } : {}),
        });
      } catch {
        // skip unreadable chat
      }
    }
    return out;
  }

  async function getChat(id: string): Promise<ChatEntity | null> {
    const path = await findChatPath(id);
    return path ? readChat(path) : null;
  }

  async function uniqueChatPath(title: string, datePrefix: string, ignoreRel?: string): Promise<string> {
    const slug = slugify(title);
    for (let n = 1; ; n++) {
      const base = `${datePrefix}-${slug}${n === 1 ? '' : `-${n}`}`;
      const rel = `chats/${base}.md`;
      if (rel === ignoreRel || !(await fileExists(ctx, rel))) return rel;
    }
  }

  async function createChat(
    input: {
      title?: string;
      model?: string;
      provider?: string;
      modelId?: string;
      channel?: string;
      sessionMode?: 'chat' | 'code';
      projectRoot?: string;
      projectName?: string;
      branchedFrom?: { chatId: string; title: string; turnIndex: number };
    } = {},
  ): Promise<ChatEntity> {
    const title = input.title?.trim() || 'New chat';
    const now = nowIso();
    const rel = await uniqueChatPath(title, now.slice(0, 10));
    const fm: Loose = {
      id: newId('k'),
      title,
      ...(input.model ? { model: input.model } : {}),
      ...(input.provider ? { model_provider: input.provider } : {}),
      ...(input.modelId ? { model_id: input.modelId } : {}),
      ...(input.channel ? { channel: input.channel } : {}),
      session_mode: input.sessionMode === 'code' ? 'code' : 'chat',
      ...(input.sessionMode === 'code' && input.projectRoot?.trim()
        ? {
            project_root: input.projectRoot.trim(),
            project_name: input.projectName?.trim() || input.projectRoot.trim().split(/[\\/]/).filter(Boolean).pop() || 'Project',
          }
        : {}),
      ...(input.branchedFrom ? { branched_from: input.branchedFrom } : {}),
      created: now,
      updated: now,
    };
    const raw = serializeMd(fm, '');
    await ctx.writer.write(rel, raw);
    indexChat(ctx, rel, raw);
    return toSummary(fm, rel, '');
  }

  async function appendTurn(chatId: string, turn: AppendTurnInput): Promise<ChatEntity> {
    const path = await findChatPath(chatId);
    if (!path) throw new Error(`chat not found: ${chatId}`);
    const raw = (await readText(ctx, path))!;
    const { data, body } = parseMd(raw, LooseFrontmatter, path);
    const heading = turn.role === 'user' ? '## User' : '## Flowr';
    const toolLines = (turn.toolLog ?? '')
      .split('\n')
      .map((l) => l.trim().replace(/--+>/g, '→'))
      .filter(Boolean);
    const toolBlock = toolLines.length ? `\n${toolLines.map((l) => `<!-- tool: ${l} -->`).join('\n')}\n` : '';
    const metaBlock = turn.meta ? `\n<!-- turn: ${turn.meta} -->\n` : '';
    const section = `${heading}\n\n${turn.content.trim()}\n${toolBlock}${metaBlock}`;
    const nextBody = body.trim() ? `${body.trimEnd()}\n\n${section}` : section;
    const next = { ...(data as Loose), updated: nowIso() };
    const content = serializeMd(next, nextBody);
    await ctx.writer.write(path, content);
    indexChat(ctx, path, content);
    return toSummary(next, path, nextBody);
  }

  /** Append a resolved in-chat card summary (`<!-- card: … -->`) to the last turn (no new heading). */
  async function appendChatCard(chatId: string, card: ToolCardRecord): Promise<ChatEntity> {
    if (!isValidToolCardRecord(card)) throw new Error('invalid tool card record');
    const path = await findChatPath(chatId);
    if (!path) throw new Error(`chat not found: ${chatId}`);
    const raw = (await readText(ctx, path))!;
    const { data, body } = parseMd(raw, LooseFrontmatter, path);
    if (body.split('\n').some((line) => parseToolCardLine(line)?.id === card.id)) {
      return toSummary(data as Loose, path, body);
    }
    const line = formatToolCardComment(card);
    const nextBody = body.trim() ? `${body.trimEnd()}\n\n${line}` : line;
    const next = { ...(data as Loose), updated: nowIso() };
    const content = serializeMd(next, nextBody);
    await ctx.writer.write(path, content);
    indexChat(ctx, path, content);
    return toSummary(next, path, nextBody);
  }

  /** Mark the last persisted error turn as dismissed so reloads keep the Error dismissed chip and no red dot. */
  async function dismissLastError(chatId: string): Promise<ChatEntity> {
    const path = await findChatPath(chatId);
    if (!path) throw new Error(`chat not found: ${chatId}`);
    const raw = (await readText(ctx, path))!;
    const { data, body } = parseMd(raw, LooseFrontmatter, path);
    const lines = body.split('\n');
    let changed = false;
    for (let i = lines.length - 1; i >= 0; i--) {
      const m = /^<!--\s*turn:\s*(.*?)\s*-->$/.exec(lines[i].trim());
      if (!m) continue;
      try {
        const meta = JSON.parse(m[1]) as Record<string, unknown> | null;
        if (!meta || !meta.error) continue;
        if (meta.errorDismissed === true) break;
        lines[i] = `<!-- turn: ${formatTurnMeta({ ...meta, errorDismissed: true } as Parameters<typeof formatTurnMeta>[0])} -->`;
        changed = true;
        break;
      } catch {
        /* ignore malformed turn meta */
      }
    }
    if (!changed) return toSummary(data as Loose, path, body);
    const nextBody = lines.join('\n');
    const next = { ...(data as Loose), updated: nowIso() };
    const content = serializeMd(next, nextBody);
    await ctx.writer.write(path, content);
    indexChat(ctx, path, content);
    return toSummary(next, path, nextBody);
  }

  /** Write the compressed summary into the frontmatter and mark the original turns. */
  async function setChatSummary(chatId: string, input: { summary: string; covers: number; tokensBefore?: number; tokensAfter?: number }): Promise<ChatEntity> {
    const path = await findChatPath(chatId);
    if (!path) throw new Error(`chat not found: ${chatId}`);
    const raw = (await readText(ctx, path))!;
    const { data, body } = parseMd(raw, LooseFrontmatter, path);
    const next = {
      ...(data as Loose),
      summary: input.summary,
      summary_covers: input.covers,
      ...(typeof input.tokensBefore === 'number' ? { summary_tokens_before: input.tokensBefore } : {}),
      ...(typeof input.tokensAfter === 'number' ? { summary_tokens_after: input.tokensAfter } : {}),
      updated: nowIso(),
    };
    const nextBody = body.includes(CHAT_SUMMARY_MARKER)
      ? body
      : body.trim()
        ? `${CHAT_SUMMARY_MARKER}\n\n${body}`
        : CHAT_SUMMARY_MARKER;
    const content = serializeMd(next, nextBody);
    await ctx.writer.write(path, content);
    indexChat(ctx, path, content);
    return toSummary(next, path, nextBody);
  }

  /** Persist the provider/model used by this chat so reopening it restores the right model. */
  async function setChatModel(chatId: string, input: { provider: string; model: string; label: string }): Promise<ChatEntity> {
    const path = await findChatPath(chatId);
    if (!path) throw new Error(`chat not found: ${chatId}`);
    const raw = (await readText(ctx, path))!;
    const { data, body } = parseMd(raw, LooseFrontmatter, path);
    const cur = data as Loose;
    if (cur.model === input.label && cur.model_provider === input.provider && cur.model_id === input.model) {
      return toSummary(cur, path, body);
    }
    const next = {
      ...cur,
      model: input.label,
      model_provider: input.provider,
      model_id: input.model,
      updated: nowIso(),
    };
    const content = serializeMd(next, body);
    await ctx.writer.write(path, content);
    indexChat(ctx, path, content);
    return toSummary(next, path, body);
  }

  /** Mark where a chat came from (frontmatter `channel: telegram`). */
  async function setChatChannel(chatId: string, channel: string): Promise<ChatEntity> {
    const path = await findChatPath(chatId);
    if (!path) throw new Error(`chat not found: ${chatId}`);
    const raw = (await readText(ctx, path))!;
    const { data, body } = parseMd(raw, LooseFrontmatter, path);
    const next = { ...(data as Loose), channel, updated: nowIso() };
    const content = serializeMd(next, body);
    await ctx.writer.write(path, content);
    indexChat(ctx, path, content);
    return toSummary(next, path, body);
  }

  /** Star / unstar a chat (frontmatter `favorite: true|false`). */
  /** Move a chat to a project folder (Code sessions) or back to Unsorted. Editable anytime. */
  async function setChatProject(chatId: string, project: { root: string | null; name?: string | null }): Promise<ChatEntity> {
    const path = await findChatPath(chatId);
    if (!path) throw new Error(`chat not found: ${chatId}`);
    const raw = (await readText(ctx, path))!;
    const { data, body } = parseMd(raw, LooseFrontmatter, path);
    const cur = data as Loose;
    const { project_root: _oldRoot, project_name: _oldName, ...rest } = cur;
    const root = project.root?.trim() || null;
    const next: Loose =
      root
        ? {
            ...rest,
            project_root: root,
            project_name: project.name?.trim() || root.split(/[\\/]/).filter(Boolean).pop() || 'Project',
            updated: nowIso(),
          }
        : { ...rest, updated: nowIso() };
    const content = serializeMd(next, body);
    await ctx.writer.write(path, content);
    indexChat(ctx, path, content);
    return toSummary(next, path, body);
  }

  async function setChatFavorite(chatId: string, favorite: boolean): Promise<ChatEntity> {
    const path = await findChatPath(chatId);
    if (!path) throw new Error(`chat not found: ${chatId}`);
    const raw = (await readText(ctx, path))!;
    const { data, body } = parseMd(raw, LooseFrontmatter, path);
    const next = { ...(data as Loose), favorite, updated: nowIso() };
    const content = serializeMd(next, body);
    await ctx.writer.write(path, content);
    indexChat(ctx, path, content);
    return toSummary(next, path, body);
  }

  async function renameChat(chatId: string, title: string): Promise<ChatEntity> {
    const path = await findChatPath(chatId);
    if (!path) throw new Error(`chat not found: ${chatId}`);
    const raw = (await readText(ctx, path))!;
    const { data, body } = parseMd(raw, LooseFrontmatter, path);
    const base = relBasename(path);
    const dateMatch = /^(\d{4}-\d{2}-\d{2})-/.exec(base);
    const datePrefix = dateMatch ? dateMatch[1] : nowIso().slice(0, 10);
    let target = path;
    if (base !== `${datePrefix}-${slugify(title)}.md`) {
      target = await uniqueChatPath(title, datePrefix, path);
    }
    const next = { ...(data as Loose), title, updated: nowIso() };
    const content = serializeMd(next, body);
    await ctx.writer.write(target, content);
    if (target !== path) {
      await ctx.writer.remove(path);
      ctx.index.removeDoc(chatId);
    }
    indexChat(ctx, target, content);
    return toSummary(next, target, body);
  }

  /**
   * Store the reply variants of an assistant turn (Slice 5k.6) and mirror the active one onto the turn
   * itself (content, tool comments, meta fields). Used by variant retries and by variant switching.
   */
  async function setTurnVariants(
    chatId: string,
    turnIndex: number,
    input: { variants: ReplyVariant[]; activeVariant: number },
  ): Promise<ChatEntity> {
    const path = await findChatPath(chatId);
    if (!path) throw new Error(`chat not found: ${chatId}`);
    const raw = (await readText(ctx, path))!;
    const { data, body } = parseMd(raw, LooseFrontmatter, path);
    const hadMarker = body.includes(CHAT_SUMMARY_MARKER);
    const turns = parseChatTurns(body);
    const turn = turns[turnIndex];
    if (!turn || turn.role !== 'assistant') throw new Error('assistant turn not found');
    const variants = input.variants;
    if (!variants.length) throw new Error('no variants');
    const activeVariant = Math.max(0, Math.min(variants.length - 1, input.activeVariant));
    const active = variants[activeVariant];
    const oldMeta: TurnMeta = turn.meta ?? {};
    const nextMeta: TurnMeta = {
      ...(oldMeta.contextWindow !== undefined ? { contextWindow: oldMeta.contextWindow } : {}),
      ...(oldMeta.compressed ? { compressed: oldMeta.compressed } : {}),
      ...(oldMeta.errorDismissed ? { errorDismissed: true } : {}),
      ...(typeof active.at === 'number' ? { at: active.at } : {}),
      ...(active.reasoning ? { reasoning: active.reasoning } : {}),
      ...(typeof active.durationMs === 'number' ? { durationMs: active.durationMs } : {}),
      ...(active.tokens ? { tokens: active.tokens } : {}),
      ...(active.model ? { model: active.model } : {}),
      ...(typeof active.finalStatus === 'string' && active.finalStatus ? { finalStatus: active.finalStatus } : {}),
      ...(active.stopped ? { stopped: true } : {}),
      ...(active.error ? { error: active.error } : {}),
      ...(Array.isArray(active.commentary) && active.commentary.length ? { commentary: active.commentary } : {}),
      ...(active.plan ? { plan: active.plan } : {}),
      variants,
      activeVariant,
    };
    const nextTurn = {
      ...turn,
      content: active.content,
      tools: (active.toolLog ?? '')
        .split('\n')
        .map((l) => l.trim())
        .filter(Boolean),
      meta: nextMeta,
    };
    const rebuilt = formatChatTurns(turns.map((t, i) => (i === turnIndex ? nextTurn : t)));
    const nextBody = hadMarker ? `${CHAT_SUMMARY_MARKER}\n\n${rebuilt}` : rebuilt;
    const next = { ...(data as Loose), updated: nowIso() };
    const content = serializeMd(next, nextBody);
    await ctx.writer.write(path, content);
    indexChat(ctx, path, content);
    return toSummary(next, path, nextBody);
  }

  async function deleteChat(chatId: string): Promise<void> {
    const path = await findChatPath(chatId);
    if (!path) throw new Error(`chat not found: ${chatId}`);
    // Remove widget state files owned by this chat's turns (best effort).
    try {
      const raw = await readText(ctx, path);
      if (raw) {
        const ids = new Set<string>();
        for (const m of raw.matchAll(/"id"\s*:\s*"([A-Za-z0-9_:-]{3,100})"/g)) ids.add(m[1]);
        for (const wid of ids) {
          await nodeFs.rm(nodePath.join(ctx.vaultDir, '.flowr', 'widget-state', `${wid}.json`), { force: true }).catch(() => undefined);
        }
      }
    } catch {
      /* cleanup is best effort */
    }
    await ctx.writer.trash(path);
    ctx.index.removeDoc(chatId);
    await cleanupOrphanAttachments(ctx.vaultDir).catch(() => []);
  }

  return { listChats, getChat, createChat, appendTurn, appendChatCard, dismissLastError, setChatSummary, setChatModel, setChatProject, setChatFavorite, setChatChannel, renameChat, deleteChat, setTurnVariants };
}

export type ChatsOps = ReturnType<typeof chatsOps>;
export { relDirname };
