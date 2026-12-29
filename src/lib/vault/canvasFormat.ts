import { z } from 'zod';
import { VaultParseError } from './frontmatter';
import { v1ElementToShape } from '@/lib/canvas/engine/v1Elements';

/**
 * Canvas files — `notes/<folder>/<Title>.flowr.json` (docs/vault-format.md §5.4,
 * `docs/whiteboard-scope.md` §3 format v2, 2026-12-26).
 *
 * v2 scene is Flowr's own: pages of Flowr shape records plus bindings as first-class
 * records, the active page and the camera. Shape records keep whatever extra fields
 * the engine stores, so new fields never get dropped. Legacy v1 files (Excalidraw-shaped
 * `scene.elements`) are upgraded on read and written back as v2 on the next save.
 * Image binaries live in the vault under assets/canvas/<sha1>.<ext> — never base64.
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

export type CanvasBackground = z.infer<typeof Background>;

const Camera = z.object({
  x: z.number(),
  y: z.number(),
  scale: z.number(),
});

export type CanvasCamera = z.infer<typeof Camera>;

const BindingRecord = z.object({
  id: z.string(),
  shapeId: z.string(),
  end: z.enum(['start', 'end']),
  targetId: z.string(),
  focus: z.number().optional(),
  gap: z.number().optional(),
  fixedPoint: z.tuple([z.number(), z.number()]).optional(),
  side: z.enum(['top', 'right', 'bottom', 'left']).optional(),
});

export type CanvasBinding = z.infer<typeof BindingRecord>;

const Element = z.record(z.string(), z.unknown());

const Page = z.object({
  id: z.string(),
  name: z.string(),
  shapes: z.array(Element).default([]),
  bindings: z.array(BindingRecord).default([]),
});

export type CanvasPage = z.infer<typeof Page>;

/** Current canvas file format (S1, schema v3 — strictly additive over v2). */
export const CANVAS_FORMAT_VERSION = 3 as const;

/** v2 files stay readable forever; `canonical()` always writes v3. */
export type CanvasFormatVersion = 2 | 3;

const CanvasFileSchema = z.object({
  formatVersion: z.union([z.literal(2), z.literal(3)]),
  id: z.string(),
  title: z.string(),
  background: Background.default({}),
  scene: z
    .object({
      pages: z.array(Page).default([]),
      activePageId: z.string().optional(),
      camera: Camera.default({ x: 0, y: 0, scale: 1 }),
    })
    .default({ pages: [], camera: { x: 0, y: 0, scale: 1 } }),
});

type CanvasFileInput = z.infer<typeof CanvasFileSchema>;
export type CanvasScene = CanvasFileInput['scene'];
export interface CanvasFile {
  formatVersion: typeof CANVAS_FORMAT_VERSION;
  id: string;
  title: string;
  background: CanvasBackground;
  scene: CanvasScene;
}

/** Body of `PATCH /api/vault/canvases/:id` — content and/or metadata updates. */
export interface CanvasUpdatePatch {
  title?: string;
  background?: CanvasBackground;
  pages?: CanvasPage[];
  activePageId?: string;
  camera?: CanvasCamera;
}

/** Legacy v1 file: Excalidraw-shaped scene elements. Read-only — never written back. */
const LegacyV1Schema = z.object({
  formatVersion: z.literal(1).optional(),
  id: z.string(),
  title: z.string(),
  background: Background.default({}),
  scene: z
    .object({
      elements: z.array(Element).default([]),
      appState: AppState.default({}),
      files: z.record(z.string(), z.unknown()).default({}),
    })
    .default({ elements: [], appState: {}, files: {} }),
});

const BACKGROUND_KEYS = ['color', 'opacity', 'pattern', 'patternOpacity', 'patternColor'] as const;

function pickBackground(bg: CanvasBackground | undefined): CanvasBackground {
  const out: CanvasBackground = {};
  if (!bg) return out;
  for (const key of BACKGROUND_KEYS) {
    if (bg[key] !== undefined) (out as Record<string, unknown>)[key] = bg[key];
  }
  return out;
}

/** Default page id for a file that never had one (legacy v1 upgrade). */
export function legacyPageId(fileId: string): string {
  return `${fileId}:page-1`;
}

/**
 * v2 → v3 shape migration (S1): text shapes gain an explicit `resizeMode` derived from the legacy
 * `fixedWidth` flag. Every other v3 field is additive and optional, so old boards render identically.
 */
export function migrateShapeToV3(shape: Record<string, unknown>): Record<string, unknown> {
  if (shape.type !== 'text' || shape.resizeMode !== undefined) return shape;
  return { ...shape, resizeMode: shape.fixedWidth === true ? 'fixed-width' : 'auto-width' };
}

/** Upgrade a legacy v1 (Excalidraw-element) file to the current document shape. */
export function upgradeLegacyCanvas(file: z.infer<typeof LegacyV1Schema>): CanvasFile {
  const pageId = legacyPageId(file.id);
  const shapes = file.scene.elements.map((el, i) => {
    const shape = v1ElementToShape(el, i, '');
    // canvasId is runtime-only; strip it from the stored record.
    const { canvasId: _cid, ...rest } = shape as unknown as Record<string, unknown>;
    return rest as Record<string, unknown>;
  });
  return canonical({
    formatVersion: CANVAS_FORMAT_VERSION,
    id: file.id,
    title: file.title,
    background: pickBackground(file.background),
    scene: {
      pages: [{ id: pageId, name: 'Page 1', shapes, bindings: [] }],
      activePageId: pageId,
      camera: { x: 0, y: 0, scale: 1 },
    },
  });
}

/** Rewrite to the canonical envelope: whitelisted keys, a page always present, valid activePageId/camera. */
function canonical(file: CanvasFileInput): CanvasFile {
  const background = pickBackground(file.background);
  const rawPages = file.scene?.pages ?? [];
  const pages: CanvasPage[] = rawPages.length > 0
    ? rawPages.map((p) => ({ id: p.id, name: p.name, shapes: (p.shapes ?? []).map(migrateShapeToV3), bindings: p.bindings ?? [] }))
    : [{ id: legacyPageId(file.id), name: 'Page 1', shapes: [], bindings: [] }];
  const activePageId = pages.some((p) => p.id === file.scene?.activePageId) ? file.scene.activePageId : pages[0].id;
  const cam = file.scene?.camera;
  const camera: CanvasCamera = {
    x: Number.isFinite(cam?.x) ? (cam!.x as number) : 0,
    y: Number.isFinite(cam?.y) ? (cam!.y as number) : 0,
    scale: Number.isFinite(cam?.scale) && (cam!.scale as number) > 0 ? (cam!.scale as number) : 1,
  };
  return {
    formatVersion: CANVAS_FORMAT_VERSION,
    id: file.id,
    title: file.title,
    background,
    scene: { pages, activePageId, camera },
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
  const record = data as Record<string, unknown>;
  const scene = record.scene as Record<string, unknown> | undefined;

  // Legacy v1: no formatVersion, or formatVersion 1, or an Excalidraw-shaped elements scene.
  if (record.formatVersion === 1 || (record.formatVersion === undefined && scene && Array.isArray(scene.elements))) {
    const legacy = LegacyV1Schema.safeParse(data);
    if (!legacy.success) {
      const issues = legacy.error.issues.map((i) => `${i.path.join('.') || '(root)'}: ${i.message}`).join('; ');
      throw new VaultParseError(`invalid canvas: ${issues}`, file, legacy.error);
    }
    return canonical(upgradeLegacyCanvas(legacy.data));
  }

  const result = CanvasFileSchema.safeParse(data);
  if (!result.success) {
    const issues = result.error.issues.map((i) => `${i.path.join('.') || '(root)'}: ${i.message}`).join('; ');
    throw new VaultParseError(`invalid canvas: ${issues}`, file, result.error);
  }
  return canonical(result.data);
}
