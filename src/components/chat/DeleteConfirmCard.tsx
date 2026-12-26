'use client'

import { useState, useRef } from 'react'
import { Check, Trash2 } from 'lucide-react'
import { cn } from '@/lib/utils'
import { vaultClient } from '@/data/vaultClient'
import { memoryClient } from '@/data/memoryClient'
import { hydrateFromVault } from '@/data/vaultSync'
import { useChatStore } from '@/data/chatStore'
import { formatCountdown } from '@/lib/chat/toolCards'
import { isAlreadyGoneDeleteError } from '@/lib/chat/deleteErrors'
import type { TaskStatus } from '@/lib/agent/toolLabels'
import { VaultRefPill } from './VaultRefPill'
import { useCardTimeout } from './useCardTimeout'

export interface DeleteItem {
  kind: 'note' | 'canvas' | 'page' | 'task' | 'chat' | 'memory' | 'skill' | 'file' | 'design'
  id: string
  title: string
  path?: string
  status?: TaskStatus
}

export interface DeletePayload {
  id: string
  at: number
  items: DeleteItem[]
}

/** Read the pending-confirmation payload from a delete_vault_items tool result. */
export function parseDeletePayload(detail?: string): DeletePayload | null {
  if (!detail) return null
  try {
    const j = JSON.parse(detail) as { confirmation?: string; id?: unknown; at?: unknown; items?: DeleteItem[] }
    if (j.confirmation !== 'delete' || !Array.isArray(j.items)) return null
    const items = j.items.filter((i) => i && typeof i.id === 'string' && typeof i.title === 'string')
    if (!items.length) return null
    return {
      id: typeof j.id === 'string' && j.id ? j.id : 'delete-legacy',
      at: typeof j.at === 'number' && Number.isFinite(j.at) ? j.at : Date.now(),
      items,
    }
  } catch {
    return null
  }
}

/** Back-compat helper: parsed items only. */
export function parseDeleteConfirmation(detail?: string): DeleteItem[] {
  return parseDeletePayload(detail)?.items ?? []
}

const keyOf = (i: DeleteItem) => `${i.kind}:${i.id}`

/**
 * In-chat deletion confirmation (task 5.9b): checkbox list of vault item pills,
 * red Delete / Cancel at the bottom. Resolved state is saved as a compact history card
 * (when Keep is enabled) and the follow-up turn is sent hidden. Empty rooms auto-cancel.
 */
export function DeleteConfirmCard({ payload, timeoutMin }: { payload: DeletePayload; timeoutMin: number }) {
  const { items, id: cardId } = payload
  const [selected, setSelected] = useState<Set<string>>(() => new Set(items.map(keyOf)))
  const [state, setState] = useState<'idle' | 'working' | 'done' | 'cancelled' | 'expired'>('idle')
  const [error, setError] = useState<string | null>(null)
  const [removed, setRemoved] = useState(0)
  const [removedKeys, setRemovedKeys] = useState<Set<string>>(() => new Set())
  const expiredRef = useRef(false)

  const visibleItems = items.filter((i) => !removedKeys.has(keyOf(i)))
  const chosen = visibleItems.filter((i) => selected.has(keyOf(i)))

  const expire = () => {
    if (state !== 'idle' || expiredRef.current) return
    expiredRef.current = true
    setState('expired')
    void useChatStore.getState().recordToolCard({
      id: cardId,
      kind: 'delete',
      status: 'expired',
      at: Date.now(),
      items: items.map((it) => ({ kind: it.kind, title: it.title, ...(it.path ? { path: it.path } : {}) })),
    })
  }
  const { remainingMs } = useCardTimeout({ createdAt: payload.at, timeoutMin, active: state === 'idle', onExpire: expire })

  if (!items.length) return null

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
      const goneNow: string[] = []
      for (const it of chosen) {
        try {
          if (it.kind === 'memory') {
            if (it.path?.startsWith('memories/')) await memoryClient.remove(it.id)
            else await vaultClient.removeBrainNode(it.id)
          }
          else if (it.kind === 'skill') await vaultClient.skillAction({ action: 'remove', name: it.id })
          else if (it.kind === 'design') await vaultClient.designAction({ action: 'remove', slug: it.id })
          else if (it.kind === 'file') await vaultClient.deleteVaultFile(it.path || it.id)
          else if (it.kind === 'task') await vaultClient.deleteTask(it.id)
          else if (it.kind === 'canvas') await vaultClient.deleteCanvas(it.id)
          else if (it.kind === 'chat') await vaultClient.deleteChat(it.id)
          else await vaultClient.deleteEntity(it.path || it.id)
          goneNow.push(keyOf(it))
        } catch (err) {
          if (isAlreadyGoneDeleteError(err)) {
            goneNow.push(keyOf(it))
            continue
          }
          failures.push(`${it.title}: ${err instanceof Error ? err.message : String(err)}`)
        }
      }
      if (goneNow.length) {
        setRemovedKeys((prev) => new Set([...prev, ...goneNow]))
        setSelected((prev) => {
          const next = new Set(prev)
          for (const k of goneNow) next.delete(k)
          return next
        })
      }
      await hydrateFromVault().catch(() => {})
      if (failures.length) {
        setError(`Could not delete — ${failures.join('; ')}`)
        setState('idle')
        return
      }
      const removedCount = goneNow.length || chosen.length
      setRemoved(removedCount)
      setState('done')
      await useChatStore.getState().recordToolCard({
        id: cardId,
        kind: 'delete',
        status: 'deleted',
        at: Date.now(),
        items: chosen.map((it) => ({ kind: it.kind, title: it.title, ...(it.path ? { path: it.path } : {}) })),
      })
      const names = chosen.map((c) => `"${c.title}"`).join(', ')
      void useChatStore.getState().send(
        `Confirmed: delete ${names}. ${chosen.length === 1 ? 'It is' : 'They are'} removed from the vault — confirm briefly.`,
        { hideUser: true },
      )
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
      setState('idle')
    }
  }

  const cancel = async () => {
    if (state !== 'idle') return
    setState('cancelled')
    await useChatStore.getState().recordToolCard({
      id: cardId,
      kind: 'delete',
      status: 'cancelled',
      at: Date.now(),
      items: items.map((it) => ({ kind: it.kind, title: it.title, ...(it.path ? { path: it.path } : {}) })),
    })
    void useChatStore.getState().send('Cancelled — do not delete anything.', { hideUser: true })
  }

  return (
    <div className="w-full max-w-[460px] rounded-[14px] border border-[var(--bone-10)] bg-[var(--surface-card)] p-4">
      <div className="text-[15px] font-medium text-[var(--bone-100)]">Select items to delete</div>
      <p className="mt-1 text-[13px] leading-relaxed text-[var(--bone-60)]">
        Choose what to remove from the vault. Deleted items go to your computer’s Recycle Bin / Trash and can be restored from there.
      </p>

      <div className="mt-3 flex flex-col gap-1">
        {visibleItems.map((it) => {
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
                kind={it.kind === 'memory' ? 'brain' : it.kind === 'page' ? 'note' : it.kind}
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
        <p className="mt-3 text-[13.5px] text-[var(--bone-60)]">Deleted {removed} item{removed === 1 ? '' : 's'}.</p>
      ) : state === 'cancelled' ? (
        <p className="mt-3 text-[13.5px] text-[var(--bone-60)]">Deletion cancelled.</p>
      ) : state === 'expired' ? (
        <p className="mt-3 text-[13.5px] text-[var(--bone-60)]">Deletion cancelled — timed out.</p>
      ) : (
        <div className="mt-3.5 flex items-center justify-between gap-2">
          <span className="text-[11.5px] leading-none text-[var(--bone-35)]">
            {remainingMs !== null ? `Cancels in ${formatCountdown(remainingMs)}` : null}
          </span>
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => void cancel()}
              disabled={state === 'working'}
              className="btn-cancel h-8 rounded-[8px] px-[15px] text-[14px]"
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
        </div>
      )}
    </div>
  )
}
