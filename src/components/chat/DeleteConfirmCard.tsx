'use client'

import { useState } from 'react'
import { Check, Trash2 } from 'lucide-react'
import { cn } from '@/lib/utils'
import { vaultClient } from '@/data/vaultClient'
import { hydrateFromVault } from '@/data/vaultSync'
import { useChatStore, type UiToolCall } from '@/data/chatStore'
import type { TaskStatus, VaultRefKind } from '@/lib/agent/toolLabels'
import { VaultRefPill } from './VaultRefPill'

export interface DeleteItem {
  kind: 'note' | 'canvas' | 'task'
  id: string
  title: string
  path?: string
  status?: TaskStatus
}

/** Read the pending-confirmation payload from a delete_vault_items tool result. */
export function parseDeleteConfirmation(detail?: string): DeleteItem[] {
  if (!detail) return []
  try {
    const j = JSON.parse(detail) as { confirmation?: string; items?: DeleteItem[] }
    if (j.confirmation === 'delete' && Array.isArray(j.items)) {
      return j.items.filter((i) => i && typeof i.id === 'string' && typeof i.title === 'string')
    }
  } catch {
    /* not a confirmation payload */
  }
  return []
}

const keyOf = (i: DeleteItem) => `${i.kind}:${i.id}`

/**
 * In-chat deletion confirmation (task 5.9b): checkbox list of vault item pills,
 * red Delete / Cancel at the bottom. Deleting goes through the vault API, then
 * the chat sends a follow-up turn so the agent can confirm.
 */
export function DeleteConfirmCard({ items, startedAt }: { items: DeleteItem[]; startedAt?: number }) {
  const [selected, setSelected] = useState<Set<string>>(() => new Set(items.map(keyOf)))
  const [state, setState] = useState<'idle' | 'working' | 'done' | 'cancelled'>('idle')
  const [error, setError] = useState<string | null>(null)
  const [removed, setRemoved] = useState(0)

  if (!items.length) return null
  const chosen = items.filter((i) => selected.has(keyOf(i)))

  const toggle = (k: string) => {
    if (state !== 'idle') return
    setSelected((prev) => (prev.has(k) ? new Set([...prev].filter((x) => x !== k)) : new Set([...prev, k])))
  }

  const confirm = async () => {
    if (!chosen.length || state !== 'idle') return
    setState('working')
    setError(null)
    try {
      const failures: string[] = []
      for (const it of chosen) {
        try {
          if (it.kind === 'task') await vaultClient.deleteTask(it.id)
          else if (it.kind === 'canvas') await vaultClient.deleteCanvas(it.id)
          else await vaultClient.deleteEntity(it.path || it.id)
        } catch (err) {
          failures.push(`${it.title}: ${err instanceof Error ? err.message : String(err)}`)
        }
      }
      await hydrateFromVault().catch(() => {})
      if (failures.length) {
        setError(`Could not delete — ${failures.join('; ')}`)
        setState('idle')
        return
      }
      setRemoved(chosen.length)
      setState('done')
      const names = chosen.map((c) => `"${c.title}"`).join(', ')
      const payload = JSON.stringify({ confirmation: 'delete', items: chosen })
      const stamp = Date.now()
      const steps: UiToolCall[] = [
        { id: `confirm-${stamp}`, name: 'delete_confirmed', args: { count: chosen.length }, state: 'ok', detail: payload },
        { id: `deleted-${stamp}`, name: 'delete_completed', args: { count: chosen.length }, state: 'ok', detail: payload },
      ]
      void useChatStore.getState().send(
        `Confirmed: delete ${names}. ${chosen.length === 1 ? 'It is' : 'They are'} removed from the vault — confirm briefly.`,
        { preSteps: steps, initialStatus: 'Deleting files…', startedAt: startedAt ?? Date.now() },
      )
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
      setState('idle')
    }
  }

  const cancel = () => {
    if (state !== 'idle') return
    setState('cancelled')
    void useChatStore.getState().send('Cancelled — do not delete anything.')
  }

  return (
    <div className="w-full max-w-[460px] rounded-[14px] border border-[var(--bone-10)] bg-[var(--surface-card)] p-4">
      <div className="text-[15px] font-medium text-[var(--bone-100)]">Select files to delete</div>
      <p className="mt-1 text-[13px] leading-relaxed text-[var(--bone-60)]">
        Choose what to remove from the vault. This can’t be undone.
      </p>

      <div className="mt-3 flex flex-col gap-1">
        {items.map((it) => {
          const k = keyOf(it)
          const on = selected.has(k)
          return (
            <button
              key={k}
              type="button"
              disabled={state !== 'idle'}
              onClick={() => toggle(k)}
              className="flex items-center gap-2.5 rounded-[8px] px-1.5 py-1 text-left transition-colors hover:bg-[var(--hover-bg)] disabled:hover:bg-transparent"
            >
              <span
                className={cn(
                  'flex h-[16px] w-[16px] shrink-0 items-center justify-center rounded-[4px] border transition-colors',
                  on ? 'border-[var(--brand-blue)] bg-[var(--brand-blue)] text-white' : 'border-[var(--bone-15)] bg-transparent',
                )}
              >
                {on ? <Check className="h-3 w-3" strokeWidth={2.6} /> : null}
              </span>
              <VaultRefPill
                kind={it.kind as VaultRefKind}
                title={it.title}
                path={it.path}
                status={it.status as TaskStatus | undefined}
                interactive={false}
              />
            </button>
          )
        })}
      </div>

      {error ? <p className="mt-2 text-[13px] leading-relaxed text-danger">{error}</p> : null}

      {state === 'done' ? (
        <p className="mt-3 text-[13.5px] text-[var(--bone-60)]">
          Deleted {removed} item{removed === 1 ? '' : 's'}.
        </p>
      ) : state === 'cancelled' ? (
        <p className="mt-3 text-[13.5px] text-[var(--bone-60)]">Deletion cancelled.</p>
      ) : (
        <div className="mt-3.5 flex justify-end gap-2">
          <button
            type="button"
            onClick={cancel}
            disabled={state === 'working'}
            className="h-8 rounded-[8px] border border-[var(--bone-10)] bg-[var(--bone-6)] px-[15px] text-[14px] font-medium text-[var(--bone-90)] transition-colors hover:bg-[var(--hover-bg)]"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={() => void confirm()}
            disabled={!chosen.length || state === 'working'}
            className={cn(
              'btn-danger flex h-8 items-center gap-1.5 rounded-[8px] px-[15px] text-[14px] font-medium',
              (!chosen.length || state === 'working') && 'cursor-default opacity-40',
            )}
          >
            <Trash2 className="h-3.5 w-3.5 shrink-0" strokeWidth={2} />
            {state === 'working' ? 'Deleting…' : chosen.length > 1 ? `Delete ${chosen.length}` : 'Delete'}
          </button>
        </div>
      )}
    </div>
  )
}
