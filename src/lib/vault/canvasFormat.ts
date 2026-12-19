import { z } from 'zod';
import { VaultParseError } from './frontmatter';

/**
 * Canvas files — `notes/<folder>/<Title>.flowr.json` (docs/vault-format.md §5.4,
 * decision #19: a forked Excalidraw scene). Elements stay opaque: the fork owns
 * their shape and we must never drop fields we don't know about. Image binaries
 * live in the vault under assets/canvas/<sha1>.<ext> — never base64 in the JSON.
 */

const AppState = z.object({
  viewBackgroundColor: z.string().optional(),
  gridSize: z.number().optional(),
  currentItemStrokeColor: z.string().optional(),
});

const Background = z.object({
  color: z.string().optional(),
  opacity: z.number().optional(),
  pattern: z.enum(['none', 'grid', 'dots']).optional(),
  patternOpacity: z.number().optional(),
  patternColor: z.string().optional(),
});

const SceneFile = z.object({
  mimeType: z.string(),
  assetPath: z.string(),
});

const Element = z.record(z.string(), z.unknown());

const CanvasFileSchema = z.object({
  formatVersion: z.literal(1),
  id: z.string(),
  title: z.string(),
  background: Background.default({}),
  scene: z
    .object({
      elements: z.array(Element).default([]),
      appState: AppState.default({}),
      files: z.record(z.string(), SceneFile).default({}),
    })
    .default({ elements: [], appState: {}, files: {} }),
});

export type CanvasFile = z.infer<typeof CanvasFileSchema>;

/** Rewrite to the canonical envelope: whitelisted appState keys, no stray fields. */
function canonical(file: CanvasFile): CanvasFile {
  const appState = file.scene.appState ?? {};
  const picked: CanvasFile['scene']['appState'] = {};
  if (appState.viewBackgroundColor !== undefined) picked.viewBackgroundColor = appState.viewBackgroundColor;
  if (appState.gridSize !== undefined) picked.gridSize = appState.gridSize;
  if (appState.currentItemStrokeColor !== undefined) picked.currentItemStrokeColor = appState.currentItemStrokeColor;
  const background: CanvasFile['background'] = {};
  for (const key of ['color', 'opacity', 'pattern', 'patternOpacity', 'patternColor'] as const) {
    if (file.background?.[key] !== undefined) (background as Record<string, unknown>)[key] = file.background[key];
  }
  return {
    formatVersion: 1,
    id: file.id,
    title: file.title,
    background,
    scene: {
      elements: file.scene?.elements ?? [],
      appState: picked,
      files: file.scene?.files ?? {},
    },
  };
}

export function serializeCanvas(file: CanvasFile): string {
  return JSON.stringify(canonical(file), null, 2) + '\n';
}

export function parseCanvas(raw: string, file?: string): CanvasFile {
  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch (err) {
    const detail = err instanceof Error ? err.message : String(err);
    throw new VaultParseError(`invalid JSON: ${detail}`, file, err);
  }
  if (data === null || typeof data !== 'object' || Array.isArray(data)) {
    throw new VaultParseError('canvas file is not a JSON object', file);
  }
  const result = CanvasFileSchema.safeParse(data);
  if (!result.success) {
    const issues = result.error.issues.map((i) => `${i.path.join('.') || '(root)'}: ${i.message}`).join('; ');
    throw new VaultParseError(`invalid canvas: ${issues}`, file, result.error);
  }
  return result.data;
}
