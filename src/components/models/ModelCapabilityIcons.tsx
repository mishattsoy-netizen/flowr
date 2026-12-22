'use client'

import { ArrowRight, AudioLines, Brain, FileText, Image as ImageIcon, Type, Video, Wrench, type LucideIcon } from 'lucide-react'
import { cn } from '@/lib/utils'
import { Tooltip } from '@/components/layout/Tooltip'

export interface CapabilityMeta {
  input: string[]
  output: string[]
  tools: boolean
  reasoning: boolean
}

type IconKey = 'text' | 'image' | 'video' | 'file' | 'audio' | 'tools' | 'reasoning'

const ICON_DEFS: Record<IconKey, { Icon: LucideIcon; label: string; square: string }> = {
  text: { Icon: Type, label: 'Text', square: 'bg-[#4DA3FF24] text-[#4DA3FF]' },
  image: { Icon: ImageIcon, label: 'Image', square: 'bg-[#3CCB7F24] text-[#3CCB7F]' },
  video: { Icon: Video, label: 'Video', square: 'bg-[#FF5A3C24] text-[#FF5A3C]' },
  file: { Icon: FileText, label: 'File', square: 'bg-[#E8B93124] text-[#E8B931]' },
  audio: { Icon: AudioLines, label: 'Audio', square: 'bg-[#A78BFA24] text-[#A78BFA]' },
  tools: { Icon: Wrench, label: 'Tools', square: 'bg-[#2DD4BF24] text-[#2DD4BF]' },
  reasoning: { Icon: Brain, label: 'Reasoning', square: 'bg-[#F472B624] text-[#F472B6]' },
}

function toIconKey(modality: string): IconKey {
  const m = modality.toLowerCase()
  if (m === 'pdf' || m === 'file' || m === 'document') return 'file'
  if (m === 'image' || m === 'vision') return 'image'
  if (m === 'video') return 'video'
  if (m === 'audio' || m === 'sound' || m === 'voice') return 'audio'
  return 'text'
}

function uniqueKeys(modalities: string[]): IconKey[] {
  return [...new Set(modalities.map(toIconKey))]
}

function IconSquare({
  kind,
  size,
  direction,
}: {
  kind: IconKey
  size: 'sm' | 'md'
  direction?: 'in' | 'out' | null
}) {
  const def = ICON_DEFS[kind]
  const Icon = def.Icon
  const label = direction ? `${def.label} ${direction === 'in' ? 'input' : 'output'}` : def.label
  return (
    <Tooltip content={label} delay={450} ignoreSuppression>
      <span
        role="img"
        aria-label={label}
        className={cn(
          'inline-flex shrink-0 items-center justify-center',
          size === 'sm' ? 'h-[18px] w-[18px] rounded-[5px]' : 'h-6 w-6 rounded-[7px]',
          def.square,
        )}
      >
        <Icon className={size === 'sm' ? 'h-3 w-3' : 'h-3.5 w-3.5'} strokeWidth={2} />
      </span>
    </Tooltip>
  )
}

/**
 * Icon-only capability pills: inputs on the left, arrow, outputs on the right,
 * then optional tools/reasoning icons. Colors: text blue, image green, video red,
 * file (PDF) yellow, audio purple, tools teal, reasoning pink.
 */
export function ModelCapabilityIcons({
  meta,
  size = 'md',
  className,
}: {
  meta?: CapabilityMeta | null
  size?: 'sm' | 'md'
  className?: string
}) {
  if (!meta) return null
  const inputs = uniqueKeys(meta.input)
  const outputs = uniqueKeys(meta.output)
  const extras: IconKey[] = []
  if (meta.tools) extras.push('tools')
  if (meta.reasoning) extras.push('reasoning')
  if (!inputs.length && !outputs.length && !extras.length) return null
  return (
    <span className={cn('inline-flex shrink-0 items-center', size === 'sm' ? 'gap-[3px]' : 'gap-1', className)}>
      {inputs.map((k) => (
        <IconSquare key={`in-${k}`} kind={k} size={size} direction="in" />
      ))}
      {inputs.length || outputs.length ? (
        <ArrowRight
          aria-hidden
          className={cn('shrink-0 text-[var(--bone-35)]', size === 'sm' ? 'mx-[1px] h-3 w-3' : 'mx-0.5 h-3.5 w-3.5')}
          strokeWidth={2}
        />
      ) : null}
      {outputs.map((k) => (
        <IconSquare key={`out-${k}`} kind={k} size={size} direction="out" />
      ))}
      {extras.length ? (
        <span className={cn('inline-flex items-center', size === 'sm' ? 'ml-[2px] gap-[3px]' : 'ml-1 gap-1')}>
          {extras.map((k) => (
            <IconSquare key={`ext-${k}`} kind={k} size={size} />
          ))}
        </span>
      ) : null}
    </span>
  )
}
