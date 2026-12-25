import type { ToolDef } from '../engine'
import type { VaultRepo } from '@/lib/vault/repo'
import { buildBrainPromptSection, DEFAULT_BRAIN } from '@/lib/vault/brain'
import { errorResult, bool, num, str } from './util'
import { buildDeletePayload, formatDeleteResult, performDeletes } from './content'

const NODE_TYPES = ['memory', 'entity', 'workspace', 'section'] as const
type NodeType = (typeof NODE_TYPES)[number]
const SIDES = ['top', 'right', 'bottom', 'left'] as const

function brainName(args: Record<string, unknown>): string {
  return str(args, 'brain') ?? DEFAULT_BRAIN
}

function sideArg(args: Record<string, unknown>, key: string): 'top' | 'right' | 'bottom' | 'left' | undefined | 'bad' {
  const v = args[key]
  if (v === undefined || v === null || v === '') return undefined
  return typeof v === 'string' && (SIDES as readonly string[]).includes(v) ? (v as 'top' | 'right' | 'bottom' | 'left') : 'bad'
}

export function brainTools(repo: VaultRepo): ToolDef[] {
  return [
    {
      name: 'brain_context',
      description:
        "Read the user's brain (their persistent context: memories, priorities, pinned workspace nodes and linked notes) compiled into text. Call this when you need to know the user's preferences, projects or focus.",
      parameters: {
        type: 'object',
        properties: { brain: { type: 'string', description: 'Brain name; defaults to "main".' } },
      },
      parallelSafe: true,
      async execute(args) {
        const brain = brainName(args)
        const section = await buildBrainPromptSection(repo, brain)
        return section.trim() || `The "${brain}" brain has no active nodes yet.`
      },
    },
    {
      name: 'brain_add_node',
      description:
        'Add a node to the brain. Types: memory (saves a Memory-page memory record), entity (links to a note, canvas or task via ref), workspace (a folder/project), section (grouping heading). Keep labels short.',
      parameters: {
        type: 'object',
        required: ['type', 'label'],
        properties: {
          type: { type: 'string', enum: [...NODE_TYPES] },
          label: { type: 'string' },
          content: { type: 'string', description: 'Node body (markdown). For entity nodes this is optional; the ref does the linking.' },
          priority: { type: 'number', description: 'Higher = more important (0 default).' },
          pinned: { type: 'boolean', description: 'Pinned nodes are always compiled into the brain context.' },
          ref: { type: 'string', description: 'For entity nodes: the id of the note/canvas/task it points at (n_…, c_…, t_…).' },
          tag_name: { type: 'string' },
          tag_color: { type: 'string' },
          brain: { type: 'string', description: 'Brain name; defaults to "main".' },
        },
      },
      async execute(args, ctx) {
        const type = str(args, 'type')
        if (!type || !(NODE_TYPES as readonly string[]).includes(type)) {
          return errorResult(`type must be one of ${NODE_TYPES.join(', ')}.`)
        }
        const label = str(args, 'label')
        if (!label) return errorResult('label is required.')
        const brain = brainName(args)
        if (type === 'memory') {
          // "Save a memory" is a Memory-page record (memories/*.md), not a brain-canvas node —
          // otherwise the agent claims success while the Memory page never shows it.
          try {
            const priorityNum = num(args, 'priority') ?? 0
            const memory = await repo.createMemory({
              title: label,
              body: typeof args.content === 'string' ? args.content : '',
              group: 'Other',
              priority: priorityNum >= 2 ? 'high' : priorityNum >= 1 ? 'normal' : 'low',
              pinned: bool(args, 'pinned') ?? false,
              source: { created_by: 'agent', chat_id: ctx?.chatId ?? null, note_paths: [] },
            })
            return `Saved memory "${memory.title}" — id ${memory.id}, path ${memory.path}. It appears in the Memory page.`
          } catch (e) {
            const msg = e instanceof Error ? e.message : String(e)
            return errorResult(
              msg === 'already exists'
                ? `A memory titled "${label}" already exists in the Memory page.`
                : `Could not save memory: ${msg}`,
            )
          }
        }
        if (!(await repo.listBrains()).includes(brain)) {
          return errorResult(`Brain "${brain}" does not exist. Available: ${(await repo.listBrains()).join(', ') || 'none'}.`)
        }
        const node = await repo.addBrainNode(brain, {
          type: type as NodeType,
          label,
          content: typeof args.content === 'string' ? args.content : undefined,
          priority: num(args, 'priority'),
          pinned: bool(args, 'pinned'),
          ref: str(args, 'ref'),
          tag_name: str(args, 'tag_name'),
          tag_color: str(args, 'tag_color'),
        })
        return `Added ${node.type} node "${node.label}" — id ${node.id}, path ${node.path}.`
      },
    },
    {
      name: 'brain_update_node',
      description:
        'Update a brain node by id: change its label, content, priority, pinned/enabled state, tag or ref. Only the fields you pass change.',
      parameters: {
        type: 'object',
        required: ['id'],
        properties: {
          id: { type: 'string', description: 'Node id (b_…).' },
          label: { type: 'string' },
          content: { type: 'string' },
          priority: { type: 'number' },
          pinned: { type: 'boolean' },
          enabled: { type: 'boolean', description: 'false hides the node from the compiled brain.' },
          ref: { type: ['string', 'null'] },
          tag_name: { type: ['string', 'null'] },
          tag_color: { type: ['string', 'null'] },
        },
      },
      async execute(args) {
        const id = str(args, 'id')
        if (!id) return errorResult('id is required.')
        const graph = await repo.getBrainGraph(brainName(args))
        if (!graph.nodes.some((n) => n.id === id)) {
          return errorResult(`Brain node not found: ${id}. Use brain_context to see the current nodes and ids.`)
        }
        const patch: Parameters<VaultRepo['updateBrainNode']>[1] = {}
        if (str(args, 'label')) patch.label = str(args, 'label')
        if (typeof args.content === 'string') patch.content = args.content
        if (num(args, 'priority') !== undefined) patch.priority = num(args, 'priority')
        if (bool(args, 'pinned') !== undefined) patch.pinned = bool(args, 'pinned')
        if (bool(args, 'enabled') !== undefined) patch.enabled = bool(args, 'enabled')
        for (const key of ['ref', 'tag_name', 'tag_color'] as const) {
          if (key in args) {
            const v = args[key]
            if (v === null || v === '') patch[key] = null
            else if (typeof v === 'string') patch[key] = v.trim()
          }
        }
        if (!Object.keys(patch).length) return errorResult('Nothing to update — pass at least one of label, content, priority, pinned, enabled, ref, tag_name, tag_color.')
        const node = await repo.updateBrainNode(id, patch)
        return `Updated brain node ${node.id} "${node.label}".`
      },
    },
    {
      name: 'brain_link',
      description: 'Draw a link from one brain node to another (both ids must exist). Optional label and side hints for the graph view.',
      parameters: {
        type: 'object',
        required: ['from', 'to'],
        properties: {
          from: { type: 'string', description: 'Source node id.' },
          to: { type: 'string', description: 'Target node id.' },
          label: { type: 'string', description: 'Short edge label, e.g. "related to".' },
          from_side: { type: 'string', enum: [...SIDES] },
          to_side: { type: 'string', enum: [...SIDES] },
          brain: { type: 'string' },
        },
      },
      async execute(args) {
        const from = str(args, 'from')
        const to = str(args, 'to')
        if (!from || !to) return errorResult('from and to (node ids) are required.')
        if (from === to) return errorResult('A node cannot link to itself.')
        const fromSide = sideArg(args, 'from_side')
        const toSide = sideArg(args, 'to_side')
        if (fromSide === 'bad' || toSide === 'bad') return errorResult(`sides must be one of ${SIDES.join(', ')}.`)
        const graph = await repo.getBrainGraph(brainName(args))
        const ids = new Set(graph.nodes.map((n) => n.id))
        if (!ids.has(from)) return errorResult(`Source node not found: ${from}.`)
        if (!ids.has(to)) return errorResult(`Target node not found: ${to}.`)
        const node = await repo.linkNodes(from, to, { label: str(args, 'label'), from_side: fromSide, to_side: toSide })
        const existed = (node.links ?? []).some((l) => l.to === to)
        return existed ? `Linked ${from} → ${to}.` : `Could not link ${from} → ${to}.`
      },
    },
    {
      name: 'brain_remove_node',
      description:
        'Ask the user to confirm removing a brain node (a memory). NEVER remove it yourself — this tool only prepares the in-chat delete confirmation card. Use it whenever the user asks to delete/forget a memory or brain node (including repeated requests after a cancel). After calling it, END YOUR TURN immediately with one short sentence and wait; do not call any more tools. Never remove memory files via run_command / shell commands. After the user confirms or cancels, the app sends you a follow-up message.',
      parameters: {
        type: 'object',
        required: ['id'],
        properties: {
          id: { type: 'string', description: 'Node id (b_…).' },
          brain: { type: 'string' },
        },
      },
      async execute(args) {
        const id = str(args, 'id')
        if (!id) return errorResult('id is required.')
        const graph = await repo.getBrainGraph(brainName(args))
        const node = graph.nodes.find((n) => n.id === id)
        if (!node) return errorResult(`Brain node not found: ${id}. Use brain_context to see the current nodes and ids.`)
        const item = { kind: 'memory' as const, id: node.id, title: node.label?.trim() || node.id, ...(node.path ? { path: node.path } : {}) }
        if ((await repo.getConfig()).ui.confirm_delete === false) {
          const res = await performDeletes(repo, [item])
          return formatDeleteResult([item], [], res)
        }
        return buildDeletePayload([item])
      },
    },
  ]
}
