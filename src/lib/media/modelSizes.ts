import type { WhisperModelName } from './tools'

/** Actual ggml file sizes from huggingface.co/ggerganov/whisper.cpp (bytes). */
export const WHISPER_MODEL_BYTES: Record<WhisperModelName, number> = {
  tiny: 77_691_713,
  base: 147_951_465,
  small: 487_601_967,
  medium: 1_533_763_059,
  'large-v3-turbo': 1_624_555_275,
}

export const WHISPER_MODEL_LABELS: Record<WhisperModelName, string> = {
  tiny: 'Tiny — fastest, rough',
  base: 'Base — fast (default)',
  small: 'Small — balanced',
  medium: 'Medium — slower, better',
  'large-v3-turbo': 'Large v3 Turbo — best, heavy',
}

/** Download estimates for managed tools (MB, decimal approx; shown in Settings). */
export const MEDIA_TOOL_DOWNLOAD_MB = {
  ytDlp: 23,
  whisper: 9,
  ffmpegWin: 114,
} as const
