'use client'

const ASCII_ROWS = [
  '·  ·  +  ·  ·  01  ·  {}  ·  //  ·  10  ·  +  ·  ·  </>  ·  ·  0x2A  ·  ·  ·  +  ·',
  '  +  ·  ·  fn()  ·  ·  ·  ·  0101  ·  ·  +  ·  ·  //  ·  ·  ·  0x7F  ·  {}  ·  ·  +',
  '·  {}  ·  +  ·  ·  ·  11  ·  //  ·  ·  ·  ++  ·  ·  ·  0x10  ·  ·  +  ·  10  ·  ·  ·',
  '  ·  ·  0x2A  ·  ·  +  ·  ·  01  ·  </>  ·  ·  ·  ·  {}  ·  ·  fn()  ·  +  ·  ·  0x01',
  '·  +  ·  ·  ·  10  ·  ·  ·  ·  0x7F  ·  ·  //  ·  +  ·  ·  ·  01  ·  ·  ·  </>  ·  ·',
  '  01  ·  ·  //  ·  ·  +  ·  {}  ·  ·  ·  ·  0x2A  ·  ·  +  ·  ·  fn()  ·  ·  10  ·  ·  +',
  '·  ·  ·  +  ·  </>  ·  ·  0x01  ·  ·  ·  ·  11  ·  ·  +  ·  ·  ·  //  ·  {}  ·  ·  ·  01',
  '  +  ·  0x7F  ·  ·  ·  ·  10  ·  ·  //  ·  +  ·  ·  ·  ·  0x2A  ·  fn()  ·  ·  ·  </>  ·',
  '·  ·  {}  ·  ·  +  ·  ·  ·  01  ·  ·  ·  //  ·  ·  0x10  ·  ·  ·  +  ·  ·  10  ·  ·  ·  +',
  '  ·  </>  ·  ·  ·  11  ·  +  ·  ·  fn()  ·  ·  ·  ·  0x2A  ·  +  ·  ·  ·  {}  ·  ·  0x01  ·',
]

/** Soft animated ASCII/dot backdrop for Code sessions. Purely decorative, theme-token driven. */
export function CodeBackdrop({ hero = false }: { hero?: boolean }) {
  return (
    <div aria-hidden="true" className="pointer-events-none absolute inset-0 overflow-hidden">
      <div className={`code-backdrop-grid absolute inset-0 ${hero ? 'code-backdrop-grid-hero' : 'opacity-45'}`} />
      <div className={`code-backdrop-glow absolute ${hero ? 'code-backdrop-glow-hero' : 'code-backdrop-glow-surface'}`} />
      <div className={`code-ascii-drift absolute inset-x-0 ${hero ? '-top-16 bottom-0' : '-top-10 bottom-0'} flex items-center justify-center`}>
        <pre className="code-ascii-text select-none whitespace-pre text-center font-mono text-[11px] leading-[23px] tracking-[0.16em]">
          {ASCII_ROWS.join('\n')}
        </pre>
      </div>
      <div className={`code-backdrop-fade absolute inset-0 ${hero ? 'opacity-95' : 'opacity-80'}`} />
    </div>
  )
}
