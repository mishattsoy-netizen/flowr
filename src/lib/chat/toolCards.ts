/** Pure helpers for in-chat user-input cards (ask_user questionnaires + delete confirmations). Client/server safe. */

export type QuestionType = 'single' | 'multi' | 'text'

export interface QuestionnaireOption {
  label: string
  description?: string
}

export interface QuestionnaireQuestion {
  id: string
  question: string
  type: QuestionType
  options: QuestionnaireOption[]
  optional?: boolean
}

export interface QuestionnairePayload {
  kind: 'ask_user'
  id: string
  title?: string
  intro?: string
  questions: QuestionnaireQuestion[]
  at: number
}

export interface ToolCardAnswer {
  question: string
  answer: string
}

export interface ToolCardVaultItem {
  kind: string
  title: string
  path?: string
}

export type ToolCardStatus = 'answered' | 'cancelled' | 'expired' | 'deleted'

export interface ToolCardRecord {
  id: string
  kind: 'ask_user' | 'delete'
  status: ToolCardStatus
  at: number
  title?: string
  summary?: string
  answers?: ToolCardAnswer[]
  items?: ToolCardVaultItem[]
}

export const MAX_QUESTIONNAIRE_QUESTIONS = 6
export const MAX_QUESTIONNAIRE_OPTIONS = 8
/** Keep the serialized payload below the loop's 6000-char tool-detail cap so it survives transcripts. */
export const MAX_QUESTIONNAIRE_PAYLOAD_CHARS = 5500

const QUESTION_TYPES: QuestionType[] = ['single', 'multi', 'text']

function newId(prefix: string): string {
  try {
    if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
      return `${prefix}_${crypto.randomUUID().replace(/-/g, '').slice(0, 12)}`
    }
  } catch {
    /* fall through */
  }
  return `${prefix}_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`
}

function oneLine(v: string): string {
  return v.replace(/\s+/g, ' ').trim()
}

function slugId(raw: unknown, fallback: string): string {
  if (typeof raw === 'string') {
    const s = raw
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9_-]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 40)
    if (s) return s
  }
  return fallback
}

/**
 * Validate and normalize model-provided `ask_user` arguments into a bounded payload.
 * Returns a plain error string the model can fix instead of throwing.
 */
export function normalizeQuestionnaireInput(
  input: unknown,
  opts: { id?: string; now?: number } = {},
): { ok: true; payload: QuestionnairePayload } | { ok: false; error: string } {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    return { ok: false, error: 'questions is required — pass 1 to 6 questions.' }
  }
  const raw = input as Record<string, unknown>
  const rawQuestions = raw.questions
  if (!Array.isArray(rawQuestions) || rawQuestions.length === 0) {
    return { ok: false, error: 'questions must be a non-empty array (1–6 questions).' }
  }
  if (rawQuestions.length > MAX_QUESTIONNAIRE_QUESTIONS) {
    return { ok: false, error: `Too many questions — ask at most ${MAX_QUESTIONNAIRE_QUESTIONS} at once.` }
  }
  const title = typeof raw.title === 'string' ? oneLine(raw.title).slice(0, 120) : ''
  const intro = typeof raw.intro === 'string' ? oneLine(raw.intro).slice(0, 400) : ''
  const questions: QuestionnaireQuestion[] = []
  const usedIds = new Set<string>()

  for (let i = 0; i < rawQuestions.length; i++) {
    const item = rawQuestions[i]
    if (!item || typeof item !== 'object' || Array.isArray(item)) {
      return { ok: false, error: `Question ${i + 1} must be an object.` }
    }
    const q = item as Record<string, unknown>
    const text = typeof q.question === 'string' ? oneLine(q.question) : ''
    if (!text) return { ok: false, error: `Question ${i + 1} needs a question string.` }
    if (text.length > 300) return { ok: false, error: `Question ${i + 1} is too long (max 300 characters).` }
    const type: QuestionType = QUESTION_TYPES.includes(q.type as QuestionType) ? (q.type as QuestionType) : 'single'
    let id = slugId(q.id, `q${i + 1}`)
    if (usedIds.has(id)) {
      let n = 2
      while (usedIds.has(`${id}-${n}`)) n += 1
      id = `${id}-${n}`
    }
    usedIds.add(id)

    let options: QuestionnaireOption[] = []
    if (type !== 'text') {
      const rawOpts = q.options
      if (!Array.isArray(rawOpts) || rawOpts.length < 2) {
        return { ok: false, error: `Question ${i + 1} needs at least 2 options (or use type "text").` }
      }
      if (rawOpts.length > MAX_QUESTIONNAIRE_OPTIONS) {
        return { ok: false, error: `Question ${i + 1} has too many options (max ${MAX_QUESTIONNAIRE_OPTIONS}).` }
      }
      const seen = new Set<string>()
      for (const o of rawOpts) {
        let label = ''
        let description = ''
        if (typeof o === 'string') label = oneLine(o)
        else if (o && typeof o === 'object' && !Array.isArray(o)) {
          const oo = o as Record<string, unknown>
          label = typeof oo.label === 'string' ? oneLine(oo.label) : ''
          description = typeof oo.description === 'string' ? oneLine(oo.description) : ''
        }
        if (!label) return { ok: false, error: `Question ${i + 1} has an option with no label.` }
        if (label.length > 120) label = `${label.slice(0, 119)}…`
        if (description.length > 240) description = `${description.slice(0, 239)}…`
        const key = label.toLowerCase()
        if (seen.has(key)) continue
        seen.add(key)
        options.push({ label, ...(description ? { description } : {}) })
      }
      if (options.length < 2) return { ok: false, error: `Question ${i + 1} needs at least 2 distinct options.` }
      // The UI always provides its own write-in row; drop a model-supplied "Other" option.
      options = options.filter((o) => !['other', 'something else', 'other…', 'other...'].includes(o.label.toLowerCase()))
      if (options.length < 2) return { ok: false, error: `Question ${i + 1} needs at least 2 real options (the UI adds "Other").` }
    }

    questions.push({
      id,
      question: text,
      type,
      options,
      ...(q.optional === true ? { optional: true } : {}),
    })
  }

  const payload: QuestionnairePayload = {
    kind: 'ask_user',
    id: opts.id ?? newId('ask'),
    ...(title ? { title } : {}),
    ...(intro ? { intro } : {}),
    questions,
    at: typeof opts.now === 'number' ? opts.now : Date.now(),
  }
  if (JSON.stringify(payload).length > MAX_QUESTIONNAIRE_PAYLOAD_CHARS) {
    return { ok: false, error: 'Questionnaire is too large — shorten the questions/options or ask fewer at once.' }
  }
  return { ok: true, payload }
}

/** Parse a questionnaire tool result (SSE detail or persisted tool log detail). */
export function parseQuestionnairePayload(detail?: string | null): QuestionnairePayload | null {
  if (!detail || typeof detail !== 'string') return null
  try {
    const j = JSON.parse(detail) as Partial<QuestionnairePayload> | null
    if (!j || typeof j !== 'object' || j.kind !== 'ask_user' || typeof j.id !== 'string') return null
    if (!Array.isArray(j.questions) || !j.questions.length) return null
    const questions: QuestionnaireQuestion[] = []
    for (const raw of j.questions) {
      if (!raw || typeof raw !== 'object') return null
      const q = raw as Partial<QuestionnaireQuestion>
      if (typeof q.question !== 'string' || !q.question.trim()) return null
      const type = QUESTION_TYPES.includes(q.type as QuestionType) ? (q.type as QuestionType) : 'single'
      const options = Array.isArray(q.options)
        ? q.options.filter((o): o is QuestionnaireOption => !!o && typeof o.label === 'string' && !!o.label.trim())
        : []
      questions.push({
        id: typeof q.id === 'string' && q.id ? q.id : `q${questions.length + 1}`,
        question: q.question,
        type,
        options: type === 'text' ? [] : options,
        ...(q.optional === true ? { optional: true } : {}),
      })
    }
    return {
      kind: 'ask_user',
      id: j.id,
      ...(typeof j.title === 'string' && j.title ? { title: j.title } : {}),
      ...(typeof j.intro === 'string' && j.intro ? { intro: j.intro } : {}),
      questions,
      at: typeof j.at === 'number' && Number.isFinite(j.at) ? j.at : Date.now(),
    }
  } catch {
    return null
  }
}

/** Scan tool calls for the most recent unresolved questionnaire payload (last wins). */
export function latestQuestionnaire(tools: Array<{ name: string; detail?: string }>): QuestionnairePayload | null {
  for (let i = tools.length - 1; i >= 0; i--) {
    if (tools[i].name !== 'ask_user') continue
    const p = parseQuestionnairePayload(tools[i].detail)
    if (p) return p
  }
  return null
}

export function formatToolCardComment(card: ToolCardRecord): string {
  return `<!-- card: ${JSON.stringify(card).replace(/-->/g, '--\\u003e')} -->`
}

const CARD_LINE_RE = /^<!--\s*card:\s*(.*?)\s*-->$/

export function parseToolCardLine(line: string): ToolCardRecord | null {
  const m = CARD_LINE_RE.exec(line.trim())
  if (!m) return null
  try {
    const j = JSON.parse(m[1]) as Partial<ToolCardRecord> | null
    if (!j || typeof j !== 'object' || typeof j.id !== 'string' || typeof j.kind !== 'string') return null
    if (j.kind !== 'ask_user' && j.kind !== 'delete') return null
    const statuses: ToolCardStatus[] = ['answered', 'cancelled', 'expired', 'deleted']
    if (!statuses.includes(j.status as ToolCardStatus)) return null
    return {
      id: j.id,
      kind: j.kind,
      status: j.status as ToolCardStatus,
      at: typeof j.at === 'number' ? j.at : Date.now(),
      ...(typeof j.title === 'string' && j.title ? { title: j.title } : {}),
      ...(typeof j.summary === 'string' && j.summary ? { summary: j.summary } : {}),
      ...(Array.isArray(j.answers)
        ? {
            answers: j.answers
              .filter((a): a is ToolCardAnswer => !!a && typeof a === 'object' && typeof (a as ToolCardAnswer).question === 'string' && typeof (a as ToolCardAnswer).answer === 'string')
              .map((a) => ({ question: a.question, answer: a.answer })),
          }
        : {}),
      ...(Array.isArray(j.items)
        ? {
            items: j.items
              .filter((it): it is ToolCardVaultItem => !!it && typeof it === 'object' && typeof (it as ToolCardVaultItem).title === 'string')
              .map((it) => ({ kind: typeof it.kind === 'string' ? it.kind : 'item', title: it.title, ...(typeof it.path === 'string' && it.path ? { path: it.path } : {}) })),
          }
        : {}),
    }
  } catch {
    return null
  }
}

export function isValidToolCardRecord(v: unknown): v is ToolCardRecord {
  if (!v || typeof v !== 'object' || Array.isArray(v)) return false
  const c = v as Partial<ToolCardRecord>
  if (typeof c.id !== 'string' || !c.id.trim()) return false
  if (c.kind !== 'ask_user' && c.kind !== 'delete') return false
  if (!['answered', 'cancelled', 'expired', 'deleted'].includes(String(c.status))) return false
  if (typeof c.at !== 'number' || !Number.isFinite(c.at)) return false
  return true
}

/** Prompt sent to the agent after the user submits the questionnaire (sent with hideUser). */
export function formatQuestionnaireFollowUp(payload: QuestionnairePayload, answers: ToolCardAnswer[]): string {
  const lines = [`Here are my answers to your questions${payload.title ? ` (${payload.title})` : ''}:`]
  answers.forEach((a, i) => {
    lines.push(`${i + 1}. ${a.question}\n   Answer: ${a.answer.trim() || 'Skipped'}`)
  })
  return lines.join('\n')
}

/** X button auto-expire deadline. Returns null when the timeout is disabled (0 / invalid). */
export const DELETE_REQUEST_TOOLS = ['delete_vault_items', 'brain_remove_node'] as const

/** Tools that only request deletion and must wait for the in-chat confirmation card. */
export function isDeleteRequestTool(name: string): boolean {
  return name === 'delete_vault_items' || name === 'brain_remove_node'
}

/**
 * Tools whose result payload is a JSON card the chat re-renders after a reload (delete
 * confirmation, questionnaire, capability switch). Their detail must stay intact: a clipped
 * payload no longer parses and the card silently disappears (a 22-item delete payload is ~4k chars).
 */
export function isCardPayloadTool(name: string): boolean {
  return name === 'ask_user' || name === 'request_capability' || isDeleteRequestTool(name)
}

/** Ceiling for card payloads so whole batches fit (150 chat items ≈ 30k chars); other tools keep the small clip. */
export const CARD_DETAIL_MAX_CHARS = 60_000

export function cardDeadline(at: number | undefined, timeoutMin: number | undefined): number | null {
  if (typeof timeoutMin !== 'number' || !Number.isFinite(timeoutMin) || timeoutMin <= 0) return null
  if (typeof at !== 'number' || !Number.isFinite(at) || at <= 0) return null
  return at + Math.round(timeoutMin * 60_000)
}

export function formatCountdown(ms: number): string {
  const total = Math.max(0, Math.ceil(ms / 1000))
  const m = Math.floor(total / 60)
  const s = total % 60
  return `${m}:${String(s).padStart(2, '0')}`
}
