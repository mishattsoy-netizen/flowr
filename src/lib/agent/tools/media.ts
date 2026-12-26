import type { ToolDef } from '../engine'
import type { VaultRepo } from '@/lib/vault/repo'
import { findChatAsset } from '@/lib/vault/attachments'
import { errorResult, str } from './util'
import { wrapUntrusted } from '../untrusted'
import { validatePublicUrl } from '../web/extract'
import { markdownToBlocks } from '@/lib/vault/noteFormat'
import {
  formatTranscriptForTool,
  transcribeAttachment,
  transcribeUrl,
  transcriptText,
  type TranscribeDeps,
} from '@/lib/media/transcribe'
import { MediaError } from '@/lib/media/tools'

export function mediaTools(repo: VaultRepo): ToolDef[] {
  return [
    {
      name: 'media_transcribe',
      description:
        'Transcribe speech from a public video/audio URL (YouTube/YouTube captions first, then local whisper.cpp; X/Instagram/TikTok best-effort) OR an uploaded audio/video attachment from this vault. Only call this when the user explicitly asks to transcribe a link or an attached/audio/video file — do not transcribe proactively. Never bypass DRM, private videos, or logins; report access errors honestly. Cite the source URL or filename in your final answer and say whether the transcript came from captions or local transcription.',
      parameters: {
        type: 'object',
        properties: {
          url: { type: 'string', description: 'Public http(s) link to a video/audio post (YouTube, X, Instagram, TikTok, etc.).' },
          attachment_id: { type: 'string', description: 'Id of an uploaded audio/video asset in this vault (use list_assets/search_assets with kind audio/video first).' },
          language: { type: 'string', description: 'Optional spoken-language hint (ISO code like en, cs, ru). Omit to auto-detect / use the original caption track.' },
          force: { type: 'boolean', description: 'Bypass the transcript cache and re-fetch/re-transcribe.' },
          save_note: { type: 'boolean', description: 'Also save the transcript as a note under notes/Transcripts.' },
        },
      },
      parallelSafe: false,
      timeoutMs: 30 * 60 * 1000,
      async execute(args, ctx) {
        const vaultDir = ctx?.vaultDir || repo.vaultDir
        const url = str(args, 'url') ?? ''
        const attachmentId = str(args, 'attachment_id') ?? ''
        if (!url && !attachmentId) return errorResult('Provide either a public media URL or an attachment_id of an uploaded audio/video file.')
        if (url && attachmentId) return errorResult('Pass either url or attachment_id, not both.')
        const language = str(args, 'language') || undefined
        const force = args.force === true
        const onStatus = (label: string, progress?: boolean) => {
          try {
            ctx?.emit?.({ type: 'status', label, ...(progress ? { progress: true } : {}) })
          } catch {
            /* status is best-effort */
          }
        }
        let cfg
        try {
          cfg = await repo.getConfig()
        } catch {
          cfg = null
        }
        const mediaCfg = {
          whisper_model: cfg?.media?.whisper_model ?? 'base',
          language: cfg?.media?.language ?? '',
          max_duration_min: cfg?.media?.max_duration_min ?? 120,
          cookies_file: cfg?.media?.cookies_file ?? '',
        }
        const deps: TranscribeDeps = { signal: ctx?.signal, onStatus }
        try {
          let result
          if (url) {
            // 5o.5: media_transcribe fetches user-supplied URLs — reuse the web SSRF guard.
            validatePublicUrl(url, cfg?.security?.allow_private_urls === true)
            result = await transcribeUrl({ vaultDir, url, config: mediaCfg, language, force, deps })
          } else {
            const asset = await findChatAsset(vaultDir, { id: attachmentId })
            if (!asset) return errorResult('No uploaded asset found with that id. Use list_assets/search_assets to find an audio or video file.')
            if (asset.kind !== 'audio' && asset.kind !== 'video') {
              return errorResult(`"${asset.name}" is ${asset.kind}; media_transcribe only works on audio or video attachments.`)
            }
            result = await transcribeAttachment({ vaultDir, asset, config: mediaCfg, language, force, deps })
          }
          let out = wrapUntrusted('media_transcribe', formatTranscriptForTool(result), { url: url || undefined, title: result.source.title || result.source.attachmentName || undefined })
          if (args.save_note === true) {
            try {
              const baseTitle = (result.source.title || result.source.attachmentName || 'Media transcript')
                .replace(/[\\/:*?"<>|]+/g, ' ')
                .replace(/\s+/g, ' ')
                .trim()
                .slice(0, 80) || 'Media transcript'
              const title = `${baseTitle} — transcript`
              const meta: string[] = []
              if (result.source.url) meta.push(`Source: ${result.source.url}`)
              if (result.source.uploader) meta.push(`Channel: ${result.source.uploader}`)
              meta.push(`Method: ${result.method === 'captions' ? 'captions' : result.method === 'cloud' ? `cloud transcription (${result.engine}${result.model ? `, ${result.model}` : ''})` : `local whisper.cpp (${result.model || 'base'})`}`)
              if (result.language) meta.push(`Language: ${result.language}`)
              const body = `${meta.join('\n')}\n\n${transcriptText(result.segments, { timestamps: true })}`
              const entity = await repo.createNote({
                title,
                parentPath: 'notes/Transcripts',
                tags: ['transcript', 'media'],
                blocks: markdownToBlocks(body),
              })
              out += `\n\nSaved note: "${entity.title}" (${entity.path}).`
            } catch (err) {
              out += `\n\nCould not save the note: ${err instanceof Error ? err.message : String(err)}`
            }
          }
          return out
        } catch (err) {
          if (err instanceof MediaError) return errorResult(err.message)
          return errorResult(`Transcription failed: ${err instanceof Error ? err.message : String(err)}`)
        }
      },
    },
  ]
}
