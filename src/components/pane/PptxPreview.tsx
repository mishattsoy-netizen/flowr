'use client'

import { useEffect, useRef, useState } from 'react'
import type { PptxDoc, PptxParagraph, PptxShape } from '@/lib/files/pptxPreview'

/**
 * Slide-canvas preview for .pptx files in the pane: every slide is drawn at its real 16:9 (or 4:3)
 * proportions from the slide geometry — backgrounds, shapes/bars, text boxes with their font sizes,
 * colors, alignment and bullets — scaled to fit the pane width.
 */

const BASE_W = 960
const EMU_PER_INCH = 914400
const FONT_STACK = '"Segoe UI", "Helvetica Neue", system-ui, sans-serif'

function ParagraphView({ p, pxPerPt }: { p: PptxParagraph; pxPerPt: number }) {
  const size = p.runs.find((r) => r.size)?.size ?? 18
  return (
    <div
      style={{
        display: 'flex',
        alignItems: 'flex-start',
        gap: p.bullet ? `${Math.round(size * pxPerPt * 0.45)}px` : 0,
        marginBottom: p.spaceAfter ? `${p.spaceAfter * pxPerPt}px` : 0,
        textAlign: p.align === 'ctr' ? 'center' : p.align === 'r' ? 'right' : 'left',
        justifyContent: p.align === 'ctr' ? 'center' : p.align === 'r' ? 'flex-end' : 'flex-start',
      }}
    >
      {p.bullet ? (
        <span
          style={{
            flexShrink: 0,
            fontSize: `${size * pxPerPt}px`,
            lineHeight: 1.28,
            color: p.runs[0]?.color ? `#${p.runs[0].color}` : '#1f1f1e',
          }}
        >
          {p.bullet}
        </span>
      ) : null}
      <span style={{ minWidth: 0, whiteSpace: 'pre-wrap' }}>
        {p.runs.map((r, i) => (
          <span
            key={i}
            style={{
              fontSize: `${(r.size ?? size) * pxPerPt}px`,
              fontWeight: r.bold ? 700 : 400,
              fontStyle: r.italic ? 'italic' : 'normal',
              color: r.color ? `#${r.color}` : '#1f1f1e',
              lineHeight: 1.28,
            }}
          >
            {r.text}
          </span>
        ))}
      </span>
    </div>
  )
}

function ShapeView({ shape, pxPerPt }: { shape: PptxShape; pxPerPt: number }) {
  const radius = shape.shape === 'roundRect' ? 10 : shape.shape === 'ellipse' ? '999px' : 0
  const justify = shape.anchor === 'ctr' ? 'center' : shape.anchor === 'b' ? 'flex-end' : 'flex-start'
  return (
    <div
      style={{
        position: 'absolute',
        left: `${shape.x * 100}%`,
        top: `${shape.y * 100}%`,
        width: `${shape.w * 100}%`,
        height: `${shape.h * 100}%`,
        background: shape.fill ? `#${shape.fill}` : 'transparent',
        borderRadius: radius,
        overflow: 'hidden',
        display: shape.paragraphs?.length ? 'flex' : undefined,
        flexDirection: 'column',
        justifyContent: justify,
      }}
    >
      {shape.paragraphs?.map((p, i) => <ParagraphView key={i} p={p} pxPerPt={pxPerPt} />)}
    </div>
  )
}

function SlideCanvas({ slide, width, height, pxPerPt }: { slide: PptxDoc['slides'][number]; width: number; height: number; pxPerPt: number }) {
  const empty = slide.shapes.length === 0
  return (
    <div
      style={{
        position: 'relative',
        width: BASE_W,
        height: (BASE_W * height) / width,
        transform: `scale(${width / BASE_W})`,
        transformOrigin: 'top left',
        background: slide.background ? `#${slide.background}` : '#ffffff',
        fontFamily: FONT_STACK,
        overflow: 'hidden',
      }}
    >
      {empty ? (
        <div style={{ padding: '6% 7%' }}>
          <div style={{ fontSize: 30, fontWeight: 700, color: '#1f1f1e' }}>{slide.title || 'Empty slide'}</div>
          {slide.lines.map((line, i) => (
            <div key={i} style={{ fontSize: 18, color: '#444', marginTop: 10 }}>
              • {line}
            </div>
          ))}
        </div>
      ) : (
        slide.shapes.map((s, i) => <ShapeView key={i} shape={s} pxPerPt={pxPerPt} />)
      )}
    </div>
  )
}

export function PptxPreview({ doc, name }: { doc: PptxDoc; name: string }) {
  const wrapRef = useRef<HTMLDivElement | null>(null)
  const [boxW, setBoxW] = useState(0)

  useEffect(() => {
    const el = wrapRef.current
    if (!el) return
    const measure = () => setBoxW(Math.max(220, Math.min(820, el.clientWidth - 32)))
    measure()
    const ro = new ResizeObserver(measure)
    ro.observe(el)
    return () => ro.disconnect()
  }, [])

  const ratio = doc.width > 0 ? doc.height / doc.width : 9 / 16
  const pxPerPt = BASE_W / (doc.width / EMU_PER_INCH) / 72

  return (
    <div ref={wrapRef} className="h-full overflow-auto bg-[var(--bone-2)]">
      {boxW > 0 ? (
        <div className="mx-auto flex flex-col gap-5 px-4 py-5">
          {doc.slides.length === 0 ? (
            <p className="text-center text-[13px] text-[var(--bone-50)]">This presentation has no slides.</p>
          ) : (
            doc.slides.map((slide, i) => (
              <div key={i} className="flex flex-col gap-1.5">
                <span className="text-[10.5px] font-medium uppercase tracking-[0.08em] text-[var(--bone-35)]">
                  Slide {i + 1} / {doc.slides.length}
                </span>
                <div
                  className="overflow-hidden rounded-[8px] border border-[var(--bone-8)] shadow-[0_1px_3px_rgba(0,0,0,0.18)]"
                  style={{ width: boxW, height: boxW * ratio }}
                  aria-label={`${name} — slide ${i + 1}`}
                >
                  <SlideCanvas slide={slide} width={boxW} height={boxW * ratio} pxPerPt={pxPerPt} />
                </div>
              </div>
            ))
          )}
        </div>
      ) : null}
    </div>
  )
}
