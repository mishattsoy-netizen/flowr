import { describe, expect, it } from 'vitest'
import fs from 'node:fs'
import path from 'node:path'

function walk(dir: string, visit: (file: string) => void) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === 'node_modules' || entry.name === '.next') continue
    const full = path.join(dir, entry.name)
    if (entry.isDirectory()) walk(full, visit)
    else if (/\.(ts|tsx|css)$/.test(entry.name)) visit(full)
  }
}

describe('Flowr bone alpha tokens', () => {
  it('defines every --bone-N token used in src in both theme blocks', () => {
    const cssPath = path.join(process.cwd(), 'src/app/globals.css')
    const css = fs.readFileSync(cssPath, 'utf8')
    const used = new Set<number>()
    walk(path.join(process.cwd(), 'src'), (file) => {
      const text = fs.readFileSync(file, 'utf8')
      for (const m of text.matchAll(/--bone-(\d+)/g)) used.add(Number(m[1]))
    })
    expect(used.size).toBeGreaterThan(12)
    const missing: string[] = []
    for (const n of [...used].sort((a, b) => a - b)) {
      const definitions = css.match(new RegExp(`--bone-${n}:`, 'g'))?.length ?? 0
      if (definitions < 2) missing.push(`--bone-${n}: ${definitions} definition(s)`)
    }
    expect(missing, 'Every used bone token must exist in :root and .dark; undefined tokens fall back to currentColor and show up as white strokes').toEqual([])
  })

  it('does not use a full-strength bone-100 border in app chrome utilities', () => {
    const css = fs.readFileSync(path.join(process.cwd(), 'src/app/globals.css'), 'utf8')
    expect(css).not.toMatch(/border\s+border-\[var\(--bone-100\)\]/)
  })
})
