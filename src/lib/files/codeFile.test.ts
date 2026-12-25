import { describe, expect, it } from 'vitest'
import { isCodeFile } from './codeFile'

describe('isCodeFile (VS Code appears only for code-related files)', () => {
  it('accepts source and config files', () => {
    for (const f of ['app.tsx', 'server.ts', 'main.py', 'script.sh', 'config.json', 'flowr.yml', 'styles.css', 'query.sql', 'Dockerfile', '.env']) {
      expect(isCodeFile(f), f).toBe(true)
    }
  })

  it('rejects notes, plain text, data tables, html pages and documents', () => {
    for (const f of ['notes.md', 'readme.txt', 'data.csv', 'page.html', 'index.htm', 'report.pdf', 'brief.docx', 'deck.pptx', 'logo.png', 'noext']) {
      expect(isCodeFile(f), f).toBe(false)
    }
  })
})
