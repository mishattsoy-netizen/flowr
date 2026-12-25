import * as path from 'node:path'

/**
 * Code-related files that make sense to open in VS Code from the file viewer's "Open with" menu.
 * Notes, plain text, CSV/TSV, logs, HTML pages and media are excluded — those open in their
 * default app (browser, editor, media player).
 */
export const CODE_FILE_EXTS = new Set([
  'ts', 'tsx', 'mts', 'cts', 'js', 'jsx', 'mjs', 'cjs',
  'py', 'pyi', 'rb', 'go', 'rs', 'java', 'kt', 'kts', 'swift', 'c', 'h', 'cc', 'cpp', 'cxx', 'hpp', 'hh',
  'cs', 'php', 'sh', 'bash', 'zsh', 'fish', 'ps1', 'bat', 'cmd', 'sql', 'css', 'scss', 'sass', 'less',
  'vue', 'svelte', 'astro', 'dart', 'lua', 'r', 'ex', 'exs', 'hs', 'clj', 'scala', 'pl', 'zig', 'nim',
  'json', 'jsonc', 'json5', 'yml', 'yaml', 'toml', 'ini', 'cfg', 'conf', 'xml', 'graphql', 'gql', 'proto',
  'dockerfile', 'makefile', 'gitignore', 'env',
])

/** True for source/config files (never HTML pages, Markdown, plain text or CSV). */
export function isCodeFile(fileName: string): boolean {
  const base = path.basename(fileName).toLowerCase()
  if (base === 'dockerfile' || base === 'makefile' || base === '.gitignore' || base === '.env') return true
  const ext = path.extname(base).replace(/^\./, '')
  if (!ext) return false
  return CODE_FILE_EXTS.has(ext)
}
