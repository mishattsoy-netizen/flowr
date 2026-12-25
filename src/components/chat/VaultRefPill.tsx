'use client'

import { Tooltip } from '@/components/layout/Tooltip'
import {
  Brain,
  Circle,
  CircleCheck,
  CircleDashed,
  File,
  FileText,
  Palette,
  Folder,
  LayoutDashboard,
  Layers,
  ListTodo,
  MessageSquare,
  Puzzle,
  Wand2,
  type LucideIcon,
} from 'lucide-react'
import { cn } from '@/lib/utils'
import type { TaskStatus, VaultRefKind } from '@/lib/agent/toolLabels'
import { useStore } from '@/data/store'
import { useChatStore } from '@/data/chatStore'
import { usePaneStore } from '@/data/paneStore'
import { openDocInWorkspace, openFileInPane } from '@/lib/openTargets'

/** Task pills: soft status background + full-strength status text and status icon. */
const STATUS_STYLE: Record<TaskStatus, { cls: string; Icon: LucideIcon }> = {
  todo: { cls: 'bg-[var(--tone-blue-soft)] text-blue-400', Icon: Circle },
  'in-progress': { cls: 'bg-[var(--tone-amber-soft)] text-amber-400', Icon: CircleDashed },
  done: { cls: 'bg-[var(--tone-green-soft)] text-emerald-400', Icon: CircleCheck },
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
  chat: MessageSquare,
  file: File,
  design: Palette,
}

interface EntityLike {
  id: string
  title?: string
  path?: string
}

/** Open a pill's target in the right split pane's Focus tab (5m.7). Returns false when unsupported. */
function openVaultRefInPane(kind: VaultRefKind, path?: string, title?: string): boolean {
  try {
    const pane = usePaneStore.getState()
    if (kind === 'skill') {
      const name = path || title
      if (!name) return false
      pane.openTarget({ kind: 'skill', name, ...(title ? { title } : {}) })
      return true
    }
    if (kind === 'file') {
      if (!path) return false
      pane.openTarget({ kind: 'file', path, ...(title ? { title } : {}) }, { keep: true })
      return true
    }
    if (kind === 'note' || kind === 'canvas') {
      const st = useStore.getState()
      const ents = ((st.entities ?? []) as unknown as EntityLike[])
      const ent =
        (path ? ents.find((e) => e.path === path) : undefined) ?? (title ? ents.find((e) => e.title === title) : undefined)
      if (!ent) return false
      pane.openTarget({ kind: 'entity', entityId: ent.id })
      return true
    }
  } catch {
    /* fall through to the main-area navigation */
  }
  return false
}

/** Open a vault item from a pill using the chat routing policy. */
export function openVaultRef(kind: VaultRefKind, path?: string, title?: string, opts?: { split?: boolean }): void {
  try {
    const st = useStore.getState()
    const ents = ((st.entities ?? []) as unknown as EntityLike[])
    // Notes/canvases always open/activate a workspace document tab.
    if (kind === 'note' || kind === 'canvas') {
      const ent =
        (path ? ents.find((e) => e.path === path) : undefined) ?? (title ? ents.find((e) => e.title === title) : undefined)
      if (ent) {
        openDocInWorkspace(ent.id)
        return
      }
    }
    // File pills open a file-preview tab in the split pane.
    if (kind === 'file') {
      if (path || title) openFileInPane(path || title || '', title)
      return
    }
    if (opts?.split && openVaultRefInPane(kind, path, title)) return
    if (kind === 'brain') {
      st.setActiveEntityId('brain')
      return
    }
    if (kind === 'task') {
      st.setActiveEntityId('tracker')
      return
    }
    if (kind === 'plugin' || kind === 'skill' || kind === 'design') {
      st.openModal({ kind: 'settings', tab: 'plugins' } as never)
      return
    }
    if (kind === 'folder') return
    if (kind === 'chat') {
      const cs = useChatStore.getState()
      const conv = cs.conversations.find((c) => (path ? c.path === path : false) || (title ? c.title === title : false))
      if (conv) void cs.openChat(conv.id)
      st.setActiveEntityId('chat')
      return
    }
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
  /** false = display-only span (no click, no nested button issues inside rows). */
  interactive?: boolean
  /** In chat answers: click opens the target in the right split pane (Ctrl/⌘ = main area). */
  split?: boolean
}

/** Clickable vault reference chip: task (status-coloured) or mono content pill with its type icon. */
export function VaultRefPill({ kind, title, path, status, className, interactive = true, split = false }: VaultRefPillProps) {
  const task = kind === 'task' && status ? STATUS_STYLE[status] : null
  const Icon = task ? task.Icon : KIND_ICON[kind] ?? FileText
  const cls = cn(
    'inline-flex h-[21px] max-w-full items-center gap-1 rounded-[6px] px-1.5 align-middle text-[12.5px] font-medium leading-[1.3] transition-colors',
    task ? task.cls : 'bg-[var(--bone-6)] text-[var(--bone-90)]',
    interactive && !task && 'hover:bg-[var(--bone-10)]',
    className,
  )
  const inner = (
    <>
      <Icon className="h-3 w-3 shrink-0" strokeWidth={2} />
      <span className="truncate leading-[1.3]">{title}</span>
    </>
  )
  if (!interactive) {
    return (
      <Tooltip content={path || title} delay={400}>
        <span aria-label={path || title} className={cls}>
          {inner}
        </span>
      </Tooltip>
    )
  }
  return (
    <Tooltip content={path || title} delay={400}>
      <button
        type="button"
        aria-label={path || title}
        onClick={(e) => {
          e.stopPropagation()
          const toPane = split && !e.metaKey && !e.ctrlKey
          openVaultRef(kind, path, title, toPane ? { split: true } : undefined)
        }}
        className={cls}
      >
        {inner}
      </button>
    </Tooltip>
  )
}