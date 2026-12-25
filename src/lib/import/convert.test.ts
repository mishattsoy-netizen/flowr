import { describe, expect, it } from 'vitest'
import { convertMarkdown } from './convert'

describe('convertMarkdown (obsidian)', () => {
  it('moves frontmatter title and tags out of the body', () => {
    const src = '---\ntitle: My Imported Note\ntags:\n  - trading\n  - idea\naliases: [x]\n---\n\n# Heading\n\nBody text.\n'
    const r = convertMarkdown(src, { from: 'obsidian' })
    expect(r.title).toBe('My Imported Note')
    expect(r.tags).toEqual(['trading', 'idea'])
    expect(r.markdown).not.toContain('---')
    expect(r.markdown).not.toContain('title:')
    expect(r.markdown).toContain('# Heading')
    expect(r.changes.join('\n')).toMatch(/frontmatter/i)
  })

  it('resolves wiki links against the vault and leaves unknown ones as plain text', () => {
    const src = 'See [[Trading Journal|my journal]] and [[Nowhere Note]] and [[Vault Map#Section|map]].'
    const notes: Record<string, string> = {
      'trading journal': 'notes/Trading Journal.md',
      'vault map': 'notes/Guides/Vault Map.md',
    }
    const r = convertMarkdown(src, { from: 'obsidian', resolveNote: (t) => notes[t.toLowerCase()] ?? null })
    expect(r.markdown).toContain('[my journal](flowr:note/notes/Trading%20Journal.md)'.replace(/%20/g, ' '))
    expect(r.markdown).toContain('Nowhere Note')
    expect(r.markdown).not.toContain('[[Nowhere Note]]')
    expect(r.markdown).toContain('[map](flowr:note/notes/Guides/Vault Map.md)')
    expect(r.changes.join('\n')).toMatch(/2 wiki links/)
    expect(r.changes.join('\n')).toMatch(/not found.*Nowhere Note/)
  })

  it('converts embeds: image → asset image, note → link, missing → plain', () => {
    const assets: Record<string, string> = { 'chart.png': 'assets/import/chart.png' }
    const r = convertMarkdown('![[chart.png|alt text]]\n\n![[Old Note]]\n\n![[gone.png]]', {
      from: 'obsidian',
      resolveAsset: (n) => assets[n.toLowerCase()] ?? null,
      resolveNote: (t) => (t === 'Old Note' ? 'notes/Old Note.md' : null),
    })
    expect(r.markdown).toContain('![alt text](assets/import/chart.png)')
    expect(r.markdown).toContain('[Old Note](flowr:note/notes/Old Note.md)')
    expect(r.markdown).toContain('gone.png')
    expect(r.markdown).not.toContain('![gone.png]')
    expect(r.changes.join('\n')).toMatch(/gone\.png/)
  })

  it('turns callouts into blockquotes with a bold lead and highlights into bold', () => {
    const src = '> [!warning] Watch out\n> second line\n\n> [!note]\n> plain\n\nThis is ==important== text.'
    const r = convertMarkdown(src, { from: 'obsidian' })
    expect(r.markdown).toContain('> **Watch out**\n> second line')
    expect(r.markdown).toContain('> **Note**')
    expect(r.markdown).toContain('This is **important** text.')
    expect(r.markdown).not.toContain('[!warning]')
    expect(r.markdown).not.toContain('==')
  })

  it('removes dataview blocks, flattens H4–H6 and strips sub/superscript markers', () => {
    const src = '```dataview\nTABLE file.mtime FROM "notes"\n```\n\n#### Deep heading\n\n###### Deeper\n\nH~2~O and x^2^.\n'
    const r = convertMarkdown(src, { from: 'obsidian' })
    expect(r.markdown).not.toContain('TABLE file.mtime')
    expect(r.markdown).toContain('### Deep heading')
    expect(r.markdown).toContain('### Deeper')
    expect(r.markdown).not.toContain('####')
    expect(r.markdown).toContain('H2O and x2.')
    expect(r.changes.join('\n')).toMatch(/dataview/)
    expect(r.changes.join('\n')).toMatch(/Flattened 2/)
  })

  it('converts footnotes into a numbered list and numbers inline refs', () => {
    const src = 'Claim one[^a] and claim two[^b].\n\n[^a]: First source.\n[^b]: Second source.'
    const r = convertMarkdown(src, { from: 'obsidian' })
    expect(r.markdown).toContain('Claim one[1] and claim two[2].')
    expect(r.markdown).toContain('1. First source.')
    expect(r.markdown).toContain('2. Second source.')
    expect(r.markdown).not.toContain('[^a]')
  })

  it('collects inline #tags without touching headings or code', () => {
    const src = '# Title\n\n#trading and #idea here.\n\n```\nconst x = "#code-tag"\n```\n\n`#inline-code` stays.'
    const r = convertMarkdown(src, { from: 'obsidian' })
    expect(r.tags).toEqual(['trading', 'idea'])
    expect(r.markdown).toContain('# Title')
    expect(r.markdown).not.toMatch(/#trading/)
    expect(r.markdown).toContain('"#code-tag"')
    expect(r.markdown).toContain('`#inline-code`')
  })

  it('never rewrites content inside code fences', () => {
    const src = '```md\n[[Wiki]] ==x== #tag\n```\n\nOutside [[Wiki]].'
    const r = convertMarkdown(src, { from: 'obsidian', resolveNote: () => null })
    expect(r.markdown).toContain('```md\n[[Wiki]] ==x== #tag\n```')
    expect(r.tags).toEqual([])
    expect(r.markdown).toContain('Outside Wiki.')
  })
})

describe('convertMarkdown (html / plain)', () => {
  it('converts HTML to Markdown', () => {
    const r = convertMarkdown('<h1>Title</h1><p>Hello <strong>world</strong> and <a href="https://example.com">link</a>.</p><script>bad()</script>', { from: 'html' })
    expect(r.markdown).toContain('# Title')
    expect(r.markdown).toContain('**world**')
    expect(r.markdown).toContain('[link](https://example.com)')
    expect(r.markdown).not.toContain('bad()')
    expect(r.changes.join('\n')).toMatch(/HTML/)
  })

  it('normalises plain text whitespace and line endings', () => {
    const r = convertMarkdown('Line one   \r\n\r\n\r\n\r\nLine two\t\r\n', { from: 'plain' })
    expect(r.markdown).toBe('Line one\n\nLine two\n')
    expect(r.changes.length).toBeGreaterThan(0)
  })
})
