import {
  AppWindow,
  BookOpen,
  Clock,
  File,
  FileArchive,
  FileAudio,
  FileCode,
  FileImage,
  FileJson,
  FileSpreadsheet,
  FileText,
  FileVideo,
  Folder,
  Frame,
  Globe,
  Home,
  Layers,
  ListTodo,
  MessageCircle,
  MessageCircleDashed,
  MousePointerClick,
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
    case 'page':
      return MousePointerClick
    case 'folder':
      return Folder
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
    case 'routines':
      return Clock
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
  routines: Clock,
}

/** Resolve the icon for an entity tab: custom icon → pseudo entity → entity type → generic file. */
export function resolveEntityTabIcon(
  entityId: string,
  entity?: { type?: string; icon?: string } | null,
  readOnly?: boolean,
): LucideIcon {
  // A note in reading mode shows a book in its tab.
  if (entity?.type === 'note' && readOnly) return BookOpen
  if (entity?.icon) return getEntityIcon(entity.icon) ?? entityTypeIcon(entity.type)
  if (PSEUDO_ENTITY_ICONS[entityId]) return PSEUDO_ENTITY_ICONS[entityId]
  return entity ? entityTypeIcon(entity.type) : entityTypeIcon(entityId)
}

/** Extensions grouped by the icon that best represents the file type. */
const FILE_ICON_BY_EXT: Record<string, LucideIcon> = (() => {
  const map: Record<string, LucideIcon> = {}
  const add = (icon: LucideIcon, exts: string[]) => {
    for (const e of exts) map[e] = icon
  }
  add(FileCode, [
    'ts', 'tsx', 'mts', 'cts', 'js', 'jsx', 'mjs', 'cjs', 'py', 'pyw', 'rb', 'go', 'rs', 'java', 'kt', 'kts',
    'c', 'h', 'cc', 'cpp', 'hpp', 'cs', 'php', 'swift', 'scala', 'lua', 'pl', 'r', 'dart', 'vue', 'svelte',
    'html', 'htm', 'css', 'scss', 'sass', 'less', 'sh', 'bash', 'zsh', 'fish', 'ps1', 'bat', 'cmd', 'sql',
    'yaml', 'yml', 'toml', 'ini', 'cfg', 'conf', 'env', 'xml', 'graphql', 'gql', 'proto', 'dockerfile', 'makefile',
  ])
  add(FileJson, ['json', 'jsonc', 'json5', 'jsonl', 'ndjson'])
  add(FileText, ['md', 'mdx', 'markdown', 'txt', 'text', 'rst', 'log', 'adoc', 'tex', 'pdf', 'doc', 'docx', 'rtf', 'odt'])
  add(FileSpreadsheet, ['csv', 'tsv', 'xls', 'xlsx', 'xlsm', 'ods', 'numbers'])
  add(FileImage, ['png', 'jpg', 'jpeg', 'gif', 'webp', 'bmp', 'ico', 'svg', 'avif', 'tif', 'tiff', 'heic', 'psd'])
  add(FileAudio, ['mp3', 'wav', 'ogg', 'oga', 'flac', 'm4a', 'aac', 'opus', 'wma', 'aiff'])
  add(FileVideo, ['mp4', 'm4v', 'mov', 'webm', 'mkv', 'avi', 'wmv', 'flv', 'mpg', 'mpeg'])
  add(FileArchive, ['zip', 'rar', '7z', 'tar', 'gz', 'tgz', 'bz2', 'xz', 'zst', 'iso'])
  return map
})()

/** Icon for a file path based on its extension (falls back to a generic file icon). */
export function fileIconFor(path: string): LucideIcon {
  const name = (path.replace(/\\/g, '/').split('/').pop() || '').toLowerCase()
  if (!name) return File
  if (name === 'dockerfile' || name === 'makefile') return FileCode
  if (name.startsWith('.env')) return FileCode
  const dot = name.lastIndexOf('.')
  if (dot <= 0 || dot === name.length - 1) return File
  return FILE_ICON_BY_EXT[name.slice(dot + 1)] ?? File
}
