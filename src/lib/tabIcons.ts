import {
  AppWindow,
  File,
  FileText,
  Folder,
  Frame,
  Globe,
  Home,
  Layers,
  ListTodo,
  MessageCircle,
  MessageCircleDashed,
  Plug,
  Sparkles,
  Wand2,
  type LucideIcon,
} from 'lucide-react'
import { getEntityIcon } from '@/data/icons'

/** One icon per tab type (note, canvas, interactive, folder, browser, chat…). */
export function entityTypeIcon(type?: string): LucideIcon {
  switch (type) {
    case 'note':
      return FileText
    case 'canvas':
      return Frame
    case 'interactive':
      return AppWindow
    case 'folder':
      return Folder
    case 'workspace':
      return Layers
    case 'browser':
      return Globe
    case 'chat':
    case 'session':
      return MessageCircle
    case 'temp':
      return MessageCircleDashed
    case 'tracker':
      return ListTodo
    case 'plugins':
      return Plug
    case 'dashboard':
    case 'home':
      return Home
    case 'skill':
      return Wand2
    case 'preview':
      return Globe
    default:
      return File
  }
}

export const PSEUDO_ENTITY_ICONS: Record<string, LucideIcon> = {
  dashboard: Home,
  chat: MessageCircle,
  tracker: ListTodo,
  plugins: Plug,
  browser: Globe,
  brain: Sparkles,
}

/** Resolve the icon for an entity tab: custom icon → pseudo entity → entity type → generic file. */
export function resolveEntityTabIcon(
  entityId: string,
  entity?: { type?: string; icon?: string } | null,
): LucideIcon {
  if (entity?.icon) return getEntityIcon(entity.icon) ?? entityTypeIcon(entity.type)
  if (PSEUDO_ENTITY_ICONS[entityId]) return PSEUDO_ENTITY_ICONS[entityId]
  return entity ? entityTypeIcon(entity.type) : entityTypeIcon(entityId)
}
