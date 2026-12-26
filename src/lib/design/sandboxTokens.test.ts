import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import * as fs from 'node:fs'
import * as os from 'node:os'
import * as path from 'node:path'
import { inlineDesignTokens } from './sandboxTokens'

describe('inlineDesignTokens (sandbox fonts/images)', () => {
  let dir: string
  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'flowr-tokens-'))
    fs.mkdirSync(path.join(dir, 'assets', 'fonts'), { recursive: true })
    fs.writeFileSync(path.join(dir, 'assets', 'fonts', 'test.woff2'), Buffer.from('FAKEFONT'))
    fs.writeFileSync(path.join(dir, 'assets', 'pic.png'), Buffer.from('PNGDATA'))
  })
  afterEach(() => {
    fs.rmSync(dir, { recursive: true, force: true })
  })

  it('inlines local fonts as data: URLs and strips imports/remote URLs', () => {
    const css = [
      "@import url('https://fonts.example/x.css');",
      "@font-face { font-family: 'Test'; src: url('assets/fonts/test.woff2') format('woff2'); }",
      ".hero { background: url(\"assets/pic.png\"); }",
      ".remote { background: url('https://cdn.example/x.png'); }",
      ".escape { background: url('../../flowr.yaml'); }",
    ].join('\n')
    const out = inlineDesignTokens(dir, css)
    expect(out).not.toContain('@import')
    expect(out).toContain('url("data:font/woff2;base64,')
    expect(out).toContain(Buffer.from('FAKEFONT').toString('base64'))
    expect(out).toContain('url("data:image/png;base64,')
    expect(out).not.toContain('fonts.example')
    expect(out).not.toContain('cdn.example')
    expect(out).not.toContain('flowr.yaml')
    expect(out).toContain('url(about:blank)')
  })

  it('drops assets beyond the size budget instead of inlining them', () => {
    const css = "src: url('assets/fonts/test.woff2');"
    const out = inlineDesignTokens(dir, css, 2)
    expect(out).toContain('url(about:blank)')
    expect(out).not.toContain('data:font')
  })
})
