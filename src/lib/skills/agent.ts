/**
 * Agent-authored skills (5m.5): shared validation and file writing for skills Flowr creates
 * itself (`source: agent`). Used by the `create_skill` / `update_skill` tools, by the background
 * review (pending skill proposals) and by the pending-approval route.
 */
import { promises as fs } from 'node:fs';
import * as path from 'node:path';
import type { Dirent } from 'node:fs';
import { listSkills } from '@/lib/vault/skills';
import { newId } from '@/lib/vault/schemas';
import { checkSkillStructure } from '@/lib/skills/structure';
import type { SkillProposal } from '@/lib/memory/types';

/** Agent-authored skill limits (5m.5). */
export const SKILL_NAME_MAX_CHARS = 64;
export const SKILL_DESCRIPTION_MAX_CHARS = 300;
export const SKILL_WRITE_BODY_MAX_CHARS = 24_000;
export const SKILL_EXTRA_FILE_MAX_CHARS = 40_000;
export const SKILL_FOLDER_MAX_BYTES = 200 * 1024;
export const SKILL_MAX_EXTRA_FILES = 20;

const SLUG_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

/** Normalise + validate a skill slug (lowercase kebab-case, 1–64 chars); null when invalid. */
export function skillSlug(name: string | undefined): string | null {
  const slug = (name ?? '')
    .trim()
    .toLowerCase()
    .replace(/[\s_]+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-+|-+$/g, '');
  if (!slug || slug.length > SKILL_NAME_MAX_CHARS || !SLUG_RE.test(slug)) return null;
  return slug;
}

/** Frontmatter scalar: plain when safe for YAML, JSON-quoted otherwise. */
export function yamlScalar(value: string): string {
  const plain =
    value.length > 0 && !/^[\s\-?:,[\]{}#&*!|>'"%@`]/.test(value) && !/:\s|\s#/.test(value) && !value.endsWith(':');
  return plain ? value : JSON.stringify(value);
}

export function cleanDescription(raw: string | undefined): { description: string } | { error: string } {
  const d = (raw ?? '').replace(/\s+/g, ' ').trim();
  if (!d) {
    return {
      error: 'description is required — one sentence starting with "Use when …" that says when a task matches this skill.',
    };
  }
  if (d.length > SKILL_DESCRIPTION_MAX_CHARS) {
    return {
      error: `description is ${d.length} characters — the limit is ${SKILL_DESCRIPTION_MAX_CHARS} (it is shown in the Skills list every turn).`,
    };
  }
  if (!/^use when\b/i.test(d)) {
    return {
      error:
        'description must start with "Use when …" — e.g. "Use when reviewing a diff before merging". It is the line shown in every turn\'s Skills list.',
    };
  }
  if (d.includes(':')) {
    return {
      error: 'description must not contain a colon ":" — rephrase it, e.g. "Use when reviewing a diff before merging".',
    };
  }
  return { description: d };
}

const STRUCTURE_HINT = 'read the writing-skills skill (read_skill("writing-skills")) for the template, then resend';

/** Validate a skill body against the Flowr skill structure; error text listing what is missing, or null. */
export function structureError(body: string, where: 'body' | 'new body'): string | null {
  const missing = checkSkillStructure(body);
  if (!missing.length) return null;
  return `The ${where} does not follow the Flowr skill structure (${STRUCTURE_HINT}). Missing: ${missing.join('; ')}.`;
}

export interface CleanFile {
  rel: string;
  content: string;
}

export function cleanFiles(raw: unknown): { files: CleanFile[] } | { error: string } {
  if (raw === undefined || raw === null) return { files: [] };
  if (!Array.isArray(raw)) return { error: 'files must be an array of {path, content} objects.' };
  if (raw.length > SKILL_MAX_EXTRA_FILES) {
    return { error: `Too many files — at most ${SKILL_MAX_EXTRA_FILES} per call.` };
  }
  const out: CleanFile[] = [];
  for (const item of raw) {
    const f = item as { path?: unknown; content?: unknown } | null;
    if (!f || typeof f !== 'object') return { error: 'Each file must be {path, content}.' };
    const p = typeof f.path === 'string' ? f.path : '';
    const c = typeof f.content === 'string' ? f.content : '';
    const rel = p.replace(/\\/g, '/').replace(/^\.?\/+/, '').trim();
    if (!rel) return { error: 'Every file needs a relative path, e.g. "references/checklist.md".' };
    const segs = rel.split('/');
    if (rel.startsWith('/') || /^[a-zA-Z]:/.test(rel) || segs.some((s) => s === '' || s === '.' || s === '..')) {
      return { error: `"${p}" is not a safe path inside the skill folder.` };
    }
    if (segs.some((s) => s.startsWith('.'))) {
      return { error: `"${p}" — hidden files and folders are not allowed inside a skill.` };
    }
    if (rel.toLowerCase() === 'skill.md') {
      return { error: 'Put the main instructions in "body" — do not pass SKILL.md inside files.' };
    }
    if (c.includes('\u0000')) return { error: `"${p}" looks binary — extra files must be plain text.` };
    if (c.length > SKILL_EXTRA_FILE_MAX_CHARS) {
      return { error: `"${p}" is ${c.length} characters — each extra file is limited to ${SKILL_EXTRA_FILE_MAX_CHARS}.` };
    }
    if (out.some((x) => x.rel.toLowerCase() === rel.toLowerCase())) {
      return { error: `Duplicate file path "${rel}".` };
    }
    out.push({ rel, content: c });
  }
  return { files: out };
}

export function buildSkillMd(slug: string, description: string, body: string): string {
  return ['---', `name: ${slug}`, `description: ${yamlScalar(description)}`, 'source: agent', '---', '', body.trim(), ''].join(
    '\n',
  );
}

export async function folderBytes(dirAbs: string): Promise<number> {
  let total = 0;
  let entries: Dirent[] = [];
  try {
    entries = await fs.readdir(dirAbs, { withFileTypes: true });
  } catch {
    return 0;
  }
  for (const e of entries) {
    const abs = path.join(dirAbs, e.name);
    if (e.isDirectory()) total += await folderBytes(abs);
    else if (e.isFile()) {
      try {
        total += (await fs.stat(abs)).size;
      } catch {
        /* vanished — ignore */
      }
    }
  }
  return total;
}

export function findSkill(vaultDir: string, wanted: string | undefined) {
  const key = (wanted ?? '').trim().toLowerCase();
  if (!key) return undefined;
  return listSkills(vaultDir).find((s) => s.name.toLowerCase() === key || s.dir.toLowerCase() === key);
}

export function sourceWord(source: 'bundled' | 'user' | 'agent'): string {
  return source === 'bundled' ? 'bundled with Flowr' : source === 'agent' ? 'created by Flowr' : 'owned by the user';
}

export interface WriteAgentSkillInput {
  name?: unknown;
  description?: unknown;
  body?: unknown;
  files?: unknown;
}

export type WriteAgentSkillResult =
  | { ok: true; slug: string; files: string[] }
  | { ok: false; error: string };

/** Validate and write a new agent-owned skill (skills/<slug>/SKILL.md + optional files). */
export async function writeAgentSkill(vaultDir: string, input: WriteAgentSkillInput): Promise<WriteAgentSkillResult> {
  const slug = skillSlug(typeof input.name === 'string' ? input.name : undefined);
  if (!slug) {
    return {
      ok: false,
      error:
        'name must be a lowercase kebab-case slug — letters a–z and digits 0–9 joined by single dashes, max 64 characters (e.g. "weekly-portfolio-review").',
    };
  }
  const descRes = cleanDescription(typeof input.description === 'string' ? input.description : undefined);
  if ('error' in descRes) return { ok: false, error: descRes.error };
  const body = (typeof input.body === 'string' ? input.body : '').trim();
  if (!body) return { ok: false, error: 'body is required — the step-by-step instructions the agent will follow.' };
  if (body.length > SKILL_WRITE_BODY_MAX_CHARS) {
    return {
      ok: false,
      error: `body is ${body.length} characters — the limit is ${SKILL_WRITE_BODY_MAX_CHARS}. Keep the skill short and move long details into files.`,
    };
  }
  const structErr = structureError(body, 'body');
  if (structErr) return { ok: false, error: structErr };
  const filesRes = cleanFiles(input.files);
  if ('error' in filesRes) return { ok: false, error: filesRes.error };
  const files = filesRes.files;

  const clash = findSkill(vaultDir, slug);
  if (clash) {
    return {
      ok: false,
      error: `A skill named "${clash.name}" already exists (${sourceWord(clash.source)}). ${
        clash.source === 'agent'
          ? 'Use update_skill to change it.'
          : 'Ask the user to edit it, or pick a different name.'
      }`,
    };
  }
  const dirAbs = path.join(vaultDir, 'skills', slug);
  try {
    await fs.access(dirAbs);
    return { ok: false, error: `Folder skills/${slug} already exists — pick a different name.` };
  } catch {
    /* free — good */
  }
  const md = buildSkillMd(slug, descRes.description, body);
  const total = Buffer.byteLength(md, 'utf8') + files.reduce((n, f) => n + Buffer.byteLength(f.content, 'utf8'), 0);
  if (total > SKILL_FOLDER_MAX_BYTES) {
    return { ok: false, error: `The skill is ${total} bytes — a skill folder is limited to ${SKILL_FOLDER_MAX_BYTES} bytes.` };
  }
  try {
    await fs.mkdir(dirAbs, { recursive: true });
    await fs.writeFile(path.join(dirAbs, 'SKILL.md'), md, 'utf8');
    for (const f of files) {
      const abs = path.join(dirAbs, ...f.rel.split('/'));
      await fs.mkdir(path.dirname(abs), { recursive: true });
      await fs.writeFile(abs, f.content, 'utf8');
    }
  } catch (err) {
    await fs.rm(dirAbs, { recursive: true, force: true }).catch(() => {});
    return { ok: false, error: `Could not write the skill: ${err instanceof Error ? err.message : String(err)}` };
  }
  return { ok: true, slug, files: files.map((f) => f.rel) };
}

/**
 * Turn a raw `{op: 'skill', name, description, body, reason}` review op into a pending proposal.
 * Returns null when the op does not pass the same checks create_skill enforces.
 */
export function normalizeSkillProposal(
  raw: Record<string, unknown>,
  opts: { chatId?: string | null } = {},
): SkillProposal | null {
  if (raw.op !== 'skill') return null;
  const slug = skillSlug(typeof raw.name === 'string' ? raw.name : undefined);
  if (!slug) return null;
  const descRes = cleanDescription(typeof raw.description === 'string' ? raw.description : undefined);
  if ('error' in descRes) return null;
  const body = typeof raw.body === 'string' ? raw.body.trim() : '';
  if (!body || body.length > SKILL_WRITE_BODY_MAX_CHARS) return null;
  if (checkSkillStructure(body).length) return null;
  return {
    id: newId('p'),
    op: 'skill',
    name: slug,
    description: descRes.description,
    body,
    reason: typeof raw.reason === 'string' ? raw.reason.trim().slice(0, 240) : '',
    chat_id: opts.chatId ?? null,
    created_at: new Date().toISOString(),
  };
}
