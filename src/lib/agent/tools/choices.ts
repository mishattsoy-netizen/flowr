import type { ToolDef } from '../engine'
import { normalizeChoicesInput } from '@/lib/chat/toolCards'

/**
 * `present_choices` — visual option cards (design directions, examples, plans). The user selects
 * locally (no message per click) and one Submit sends the chosen ids back to the agent as a turn.
 * Use `ask_user` for plain text questions/forms; use this when the options SHOULD BE SEEN.
 */
export function choicesTools(): ToolDef[] {
  return [
    {
      name: 'present_choices',
      description:
        'Present visual options to the user and let them pick one (or several) before you build anything: design directions, mockup examples, layout variants, plans, looks. Shows selectable cards with an optional live widget preview per option; clicking is local only and one Submit sends the picked ids back to you in a single follow-up turn. Use it instead of guessing or building many variants; use ask_user for plain text questions. options: 1–8 items {id, title, description?, preview? {widget_code, surface?, width?, height?}}; preview.widget_code is a small flowr widget (SVG or HTML fragment, tokens only, no header/outer card) rendered inside the card; mode: single (default) or multi; submit_label optional (e.g. "Use this"); allow_note false hides the note box. Calling this tool ends your turn while the user chooses — do not call other tools after it.',
      parameters: {
        type: 'object',
        required: ['title', 'options'],
        properties: {
          title: { type: 'string', description: 'Short heading, e.g. "Pick a dashboard layout".' },
          description: { type: 'string', description: 'Optional one-line context above the options.' },
          mode: { type: 'string', enum: ['single', 'multi'], description: 'single = pick one (default), multi = pick any number.' },
          options: {
            type: 'array',
            description: '1–8 choices; each can include a small preview widget.',
            items: {
              type: 'object',
              properties: {
                id: { type: 'string', description: 'Short unique id (slug).' },
                title: { type: 'string', description: 'Short option title.' },
                description: { type: 'string', description: 'Optional one-line explanation.' },
                preview: {
                  type: 'object',
                  description: 'Optional live widget preview (SVG or HTML fragment, tokens only).',
                  properties: {
                    widget_code: { type: 'string' },
                    surface: { type: 'string', enum: ['framed', 'bare', 'canvas'] },
                    width: { type: 'string', enum: ['compact', 'wide', 'full'] },
                    height: { type: 'number' },
                  },
                  required: ['widget_code'],
                },
              },
              required: ['id', 'title'],
            },
          },
          submit_label: { type: 'string', description: 'Submit button label (default "Submit").' },
          allow_note: { type: 'boolean', description: 'Set false to hide the optional note field.' },
        },
        additionalProperties: false,
      },
      parallelSafe: false,
      approvalGated: false,
      execute: async (args) => {
        const normalized = normalizeChoicesInput(args)
        if (!normalized.ok) return JSON.stringify({ error: normalized.error })
        return JSON.stringify(normalized.payload)
      },
    },
  ]
}
