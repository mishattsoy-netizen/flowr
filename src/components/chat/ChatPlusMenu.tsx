"use client";

import { Image as ImageIcon, Plug, Wand2 } from 'lucide-react';
import { useRef, useEffect } from 'react';
import { createPortal } from 'react-dom';

interface ChatPlusMenuProps {
  onClose: () => void;
  onMediaClick: () => void;
  position?: { bottom: number; left: number };
}

const EXTENSION_STUBS = [
  'Gmail', 'Figma', 'GitHub', 'Telegram', 'Obsidian', 'Notion', 'TradingView',
];

export function ChatPlusMenu({ onClose, onMediaClick, position }: ChatPlusMenuProps) {
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const handleClick = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) onClose();
    };
    document.addEventListener('mousedown', handleClick);
    return () => document.removeEventListener('mousedown', handleClick);
  }, [onClose]);

  const menu = (
    <div
      ref={ref}
      className="flowr-menu min-w-[180px] overflow-hidden"
      style={position
        ? { position: 'fixed', bottom: position.bottom, left: position.left, zIndex: 150 }
        : { position: 'absolute', bottom: '100%', left: 0, marginBottom: '8px', zIndex: 50 }}
    >
      {/* Media upload */}
      <button
        onClick={() => { onMediaClick(); onClose(); }}
        className="flowr-menu-item"
      >
        <ImageIcon className="w-4 h-4 shrink-0 opacity-60" strokeWidth={2} />
        <span className="tracking-wide">Upload Media</span>
      </button>

      {/* Extensions — stubs */}
      <div className="flex flex-col gap-[2px]">
        <div className="flowr-menu-item cursor-not-allowed opacity-50">
          <Plug className="w-4 h-4 shrink-0 opacity-60" strokeWidth={2} />
          <div className="flex flex-col">
            <p className="tracking-wide text-[var(--bone-70)]">Extensions</p>
            <p className="text-[12px] tracking-[0.06em] opacity-30 leading-none mt-0.5">Coming soon</p>
          </div>
        </div>
      </div>

      <div className="flowr-menu-divider" />

      {/* Design Mode — stub */}
      <div className="flowr-menu-item cursor-not-allowed opacity-50">
        <Wand2 className="w-4 h-4 shrink-0 opacity-60" strokeWidth={2} />
        <div className="flex flex-col">
          <p className="tracking-wide text-[var(--bone-70)]">Design Mode</p>
          <p className="text-[12px] tracking-[0.06em] opacity-30 leading-none mt-0.5">Coming soon</p>
        </div>
      </div>
    </div>
  );

  return position ? createPortal(menu, document.body) : menu;
}
