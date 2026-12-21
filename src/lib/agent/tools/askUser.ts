import type { ToolDef } from '../engine'
import { normalizeQuestionnaireInput } from '@/lib/chat/toolCards'

/**
 * `ask_user` — structured in-chat questionnaire. The UI shows the questions as a step-by-step card
 * (single choice, multi choice or free text, always with an "Other" write-in). The tool result is a
 * waiting-for-user payload; the loop stops the turn until the user answers or cancels.
 */
export function createAskUserTool(): ToolDef {
  return {
    name: 'ask_user',
    description:
      'Ask the user structured questions in the chat when you need a choice, preference or missing detail instead of guessing. Pass 1–6 concise questions in ONE call (do not call it once per question). Each question has an id, a question string, a type (single for choose-one — default, multi for pick-all-that-apply, text for an open answer), options (2–8 for single/multi; omit for text) and optional (true to allow Skip). The card always adds a write-in "Other" row — do not add an "Other" option yourself. Keep options short and concrete (2–5 is best); do not ask things you can find in the vault or web. Calling this tool ends your turn while the user answers — do not call more tools after it.',
    parameters: {
      type: 'object',
      properties: {
        title: { type: 'string', description: 'Optional short heading for the card, e.g. "How should I get the reel transcript?"' },
        intro: { type: 'string', description: 'Optional one-line context shown above the first question.' },
        questions: {
          type: 'array',
          description: '1–6 questions shown one at a time, with a review step at the end.',
          items: {
            type: 'object',
            properties: {
              id: { type: 'string', description: 'Short unique id (slug), e.g. "approach" or "language".' },
              question: { type: 'string', description: 'The question to show the user.' },
              type: {
                type: 'string',
                enum: ['single', 'multi', 'text'],
                description: 'single = choose one (default), multi = choose any number, text = open answer.',
              },
              options: {
                type: 'array',
                description: 'Choices for single/multi (2–8). Omit for text questions. Do not include "Other" — the UI adds it.',
                items: {
                  type: 'object',
                  properties: {
                    label: { type: 'string', description: 'Short option label.' },
                    description: { type: 'string', description: 'Optional one-line explanation under the label.' },
                  },
                  required: ['label'],
                },
              },
              optional: { type: 'boolean', description: 'True to let the user skip this question.' },
            },
            required: ['id', 'question'],
          },
        },
      },
      required: ['questions'],
      additionalProperties: false,
    },
    parallelSafe: false,
    approvalGated: false,
    execute: async (args) => {
      const normalized = normalizeQuestionnaireInput(args)
      if (!normalized.ok) return JSON.stringify({ error: normalized.error })
      return JSON.stringify(normalized.payload)
    },
  }
}
