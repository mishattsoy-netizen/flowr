import type { Element, Root, Text } from 'hast'

const SKIP_TAGS = new Set(['pre', 'code', 'script', 'style', 'kbd', 'samp', 'input', 'svg'])
const NO_WRAP_CHILDREN = new Set(['table', 'thead', 'tbody', 'tfoot', 'tr', 'ul', 'ol'])

function hasSkipClass(node: Element): boolean {
  const cls = Array.isArray(node.properties?.className) ? node.properties.className.join(' ') : ''
  return /\b(katex|katex-mathml|katex-html|flowr-code-shiki)\b/.test(cls)
}

/**
 * Wrap streamed words in `<span class="fade">` so newly arriving text fades in softly instead of
 * popping in. Skips code blocks, KaTeX output and structural list/table containers.
 */
export function rehypeFade() {
  let seq = 0
  return (tree: Root) => {
    const walk = (node: Root | Element) => {
      if (node.type === 'element' && (SKIP_TAGS.has(node.tagName) || hasSkipClass(node))) return
      if (!node.children) return
      const next: Array<Element | Text> = []
      for (const child of node.children) {
        if (child.type === 'text') {
          if (node.type === 'element' && NO_WRAP_CHILDREN.has(node.tagName)) {
            next.push(child)
            continue
          }
          const value = child.value
          if (!value || /^\s+$/.test(value)) {
            next.push(child)
            continue
          }
          const pos = typeof child.position?.start?.offset === 'number' ? child.position.start.offset : undefined
          let local = 0
          for (const word of value.split(/(\s+)/).filter(Boolean)) {
            if (/^\s+$/.test(word)) {
              next.push({ type: 'text', value: word })
            } else {
              const wpos = pos !== undefined ? String(pos + local) : `s${seq}`
              next.push({
                type: 'element',
                tagName: 'span',
                properties: { 'data-word': '', 'data-wpos': wpos },
                children: [{ type: 'text', value: word }],
              })
            }
            local += word.length
            seq += 1
          }
        } else if (child.type === 'element') {
          walk(child)
          next.push(child)
        }
      }
      node.children = next as typeof node.children
    }
    walk(tree)
  }
}
