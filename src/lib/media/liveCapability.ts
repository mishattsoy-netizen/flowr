/**
 * Client-safe transcription-model helpers (no Node imports — safe to use in components).
 * Kept in sync with parseTranscriptionModel in ./transcribe.ts.
 */

const LOCAL_MODELS = ['tiny', 'base', 'small', 'medium', 'large-v3-turbo'] as const
const LIVE_LOCAL_MODELS: readonly string[] = ['tiny', 'base', 'small']

/**
 * Whether a `media.whisper_model` value is fast enough for live (chunked) dictation while
 * recording: cloud Gemini transcription always is; local whisper.cpp only tiny/base/small
 * (medium/large take too long per segment on CPU and stay single-shot after stop).
 */
export function isLiveTranscriptionModel(raw: unknown): boolean {
  const name = typeof raw === 'string' ? raw.trim() : ''
  if (/^gemini:/i.test(name)) return true
  if ((LOCAL_MODELS as readonly string[]).includes(name)) return LIVE_LOCAL_MODELS.includes(name)
  // Unknown / empty falls back to local 'base' on the server, which is live-capable.
  return true
}
