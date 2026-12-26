'use client'

import { createPortal } from 'react-dom'
import { ExternalLink, Star } from 'lucide-react'
import { useChatStore } from '@/data/chatStore'
import { openChatInNewTab } from '@/lib/sidebarNavigation'

export interface ChatTabMenuTarget {
  key: string
  x: number
  y: number
}

/** Shared right-click menu for chat tabs/rows: pin chat sessions and open in a new tab. */
export function ChatTabContextMenu({
  menu,
  onClose,
}: {
  menu: ChatTabMenuTarget | null
  onClose: () => void
}) {
  const conv = useChatStore((s) => (menu ? s.conversations.find((c) => c.id === menu.key) : undefined))
  if (!menu || typeof document === 'undefined') return null

  const pinned = conv?.favorite === true
  const isDraft = menu.key === 'new' || menu.key === 'temp'
  const width = 200
  const x = Math.max(8, Math.min(menu.x, window.innerWidth - width - 12))
  const y = Math.max(8, Math.min(menu.y, window.innerHeight - 110))

  return createPortal(
    <>
      <div
        className="fixed inset-0 z-[9998]"
        onClick={onClose}
        onContextMenu={(e) => {
          e.preventDefault()
          onClose()
        }}
      />
      <div
        role="menu"
        data-popup-state="open"
        data-popup-motion="down-left"
        className="flowr-menu fixed z-[9999] w-[200px]"
        style={{ left: x, top: y }}
        onMouseDown={(e) => e.stopPropagation()}
      >
        {!isDraft && (
          <button
            type="button"
            role="menuitem"
            className="flowr-menu-item"
            onClick={() => {
              void useChatStore.getState().setFavorite(menu.key, !pinned)
              onClose()
            }}
          >
            <Star
              strokeWidth={2}
              className={pinned ? 'text-[var(--accent)]' : undefined}
              fill={pinned ? 'currentColor' : 'none'}
            />
            <span className="min-w-0 flex-1 truncate">{pinned ? 'Unpin chat' : 'Pin chat'}</span>
          </button>
        )}
        <button
          type="button"
          role="menuitem"
          className="flowr-menu-item"
          onClick={() => {
            if (!isDraft) openChatInNewTab(menu.key)
            onClose()
          }}
        >
          <ExternalLink strokeWidth={2} />
          <span className="min-w-0 flex-1 truncate">Open in new tab</span>
        </button>
      </div>
    </>,
    document.body,
  )
}
