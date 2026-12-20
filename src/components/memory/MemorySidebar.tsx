'use client';

import { useEffect, useState } from 'react';
import { LibraryBig } from 'lucide-react';
import { useStore } from '@/data/store';
import { memoryClient, type MemoryListResponse } from '@/data/memoryClient';

/** Minimal sidebar companion for the Memory page: total + groups with counts. */
export function MemorySidebarContent() {
  const [data, setData] = useState<MemoryListResponse | null>(null);

  useEffect(() => {
    let live = true;
    const load = () => {
      void memoryClient
        .list()
        .then((d) => {
          if (live) setData(d);
        })
        .catch(() => {});
    };
    load();
    window.addEventListener('flowr:memory-updated', load);
    window.addEventListener('focus', load);
    return () => {
      live = false;
      window.removeEventListener('flowr:memory-updated', load);
      window.removeEventListener('focus', load);
    };
  }, []);

  const active = data?.memories.filter((m) => m.status === 'active') ?? [];
  const counts = new Map<string, number>();
  for (const m of active) counts.set(m.group, (counts.get(m.group) ?? 0) + 1);

  return (
    <div className="flex-1 min-h-0 overflow-y-auto px-[10px] pb-3">
      <button
        type="button"
        onClick={() => useStore.getState().setActiveEntityId('brain')}
        className="sidebar-item-row flex items-center w-full cursor-pointer select-none rounded-[7px] pl-[10px] pr-[4px] h-8 group border border-transparent bg-[var(--bone-10)] text-[var(--bone-100)]"
      >
        <div className="w-[16px] shrink-0 flex items-center justify-center">
          <LibraryBig strokeWidth={2} className="w-[18px] h-[18px]" />
        </div>
        <span className="ml-[7px] flex-1 text-left text-[15px] tracking-wide">All memories</span>
        <span className="shrink-0 pr-1.5 text-[12px] font-normal tabular-nums text-[var(--bone-60)]">{active.length}</span>
      </button>
      <div className="mt-2 flex flex-col gap-[1px]">
        {(data?.groups ?? []).map((g) => {
          const n = counts.get(g.name) ?? 0;
          if (n === 0) return null;
          return (
            <div
              key={g.id}
              className="flex items-center w-full select-none rounded-[7px] pl-[10px] pr-[4px] h-8 text-[var(--bone-70)]"
            >
              <div className="w-[16px] shrink-0 flex items-center justify-center">
                <span className="h-[5px] w-[5px] rounded-full bg-[var(--bone-30)]" aria-hidden="true" />
              </div>
              <span className="ml-[7px] flex-1 truncate text-left text-[13.5px] font-normal tracking-wide">{g.name}</span>
              <span className="shrink-0 pr-1.5 text-[12px] font-normal tabular-nums text-[var(--bone-35)]">{n}</span>
            </div>
          );
        })}
      </div>
      {!data && <div className="px-[10px] py-2 text-[12.5px] font-normal text-[var(--bone-35)]">Loading…</div>}
    </div>
  );
}
