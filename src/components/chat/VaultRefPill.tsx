'use client'

import {
  Brain,
  Circle,
  CircleCheck,
  CircleDashed,
  FileText,
  Folder,
  LayoutDashboard,
  Layers,
  ListTodo,
  Puzzle,
  Wand2,
  type LucideIcon,
} from 'lucide-react'
import { cn } from '@/lib/utils'
import type { TaskStatus, VaultRefKind } from '@/lib/agent/toolLabels'
import { useStore } from '@/data/store'

/** Task pills: soft status background + full-strength status text and status icon. */
const STATUS_STYLE: Record<TaskStatus, { cls: string; Icon: LucideIcon }> = {
  todo: { cls: 'bg-blue-500/15 text-blue-400', Icon: Circle },
  'in-progress': { cls: 'bg-amber-500/15 text-amber-400', Icon: CircleDashed },
  done: { cls: 'bg-emerald-500/15 text-emerald-400', Icon: CircleCheck },
}

const KIND_ICON: Record<VaultRefKind, LucideIcon> = {
  note: FileText,
  task: ListTodo,
  canvas: LayoutDashboard,
  folder: Folder,
  brain: Brain,
  workspace: Layers,
  skill: Wand2,
  plugin: Puzzle,
}

interface EntityLike {
  id: string
  title?: string
  path?: string
}

/** Open a vault item from a pill (best effort through the app store). */
export function openVaultRef(kind: VaultRefKind, path?: string, title?: string): void {
  try {
    const st = useStore.getState()
    if (kind === 'brain') {
      st.setActiveEntityId('brain')
      return
    }
    if (kind === 'task') {
      st.setActiveEntityId('tracker')
      return
    }
    if (kind === 'plugin' || kind === 'skill') {
      st.openModal({ kind: 'settings', tab: 'plugins' } as never)
      return
    }
    if (kind === 'folder') return
    const ents = ((st.entities ?? []) as unknown as EntityLike[])
    const ent =
      (path ? ents.find((e) => e.path === path) : undefined) ?? (title ? ents.find((e) => e.title === title) : undefined)
    if (ent) st.setActiveEntityId(ent.id)
  } catch {
    /* navigation is best-effort */
  }
}

interface VaultRefPillProps {
  kind: VaultRefKind
  title: string
  path?: string
  status?: TaskStatus
  className?: string
}

/** Clickable vault reference chip: task (status-coloured) or mono content pill with its type icon. */
export function VaultRefPill({ kind, title, path, status, className }: VaultRefPillProps) {
  const task = kind === 'task' && status ? STATUS_STYLE[status] : null
  const Icon = task ? task.Icon : KIND_ICON[kind] ?? FileText
  return (
    <button
      type="button"
      title={path || title}
      onClick={(e) => {
        e.stopPropagation()
        openVaultRef(kind, path, title)
      }}
      className={cn(
        'inline-flex h-[21px] max-w-full items-center gap-1 rounded-[6px] px-1.5 align-middle text-[11.5px] font-medium leading-none transition-colors',
        task ? task.cls : 'bg-[var(--bone-6)] text-[var(--bone-90)] hover:bg-[var(--bone-10)]',
        className,
      )}
    >
      <Icon className="h-3 w-3 shrink-0" strokeWidth={2} />
      <span className="truncate">{title}</span>
    </button>
  )
}
