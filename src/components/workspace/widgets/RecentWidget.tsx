"use client";

import { useStore, Entity, generateId } from '@/data/store';
import { getEntityIcon } from '@/data/icons';
import { Clock, ChevronRight, FileText, Frame, Folder } from 'lucide-react';
import { useMemo, useState, useEffect, useRef } from 'react';
import { cn } from '@/lib/utils';
import type { EntityType } from '@/data/store.types';
import type { WidgetProps } from './types';
import { stripHtml } from '@/lib/utils';

function formatAge(ts: number) {
  const s = Math.floor((Date.now() - ts) / 1000);
  if (s < 60) return `${s}s`;
  if (s < 3600) return `${Math.floor(s / 60)}m`;
  if (s < 86400) return `${Math.floor(s / 3600)}h`;
  return `${Math.floor(s / 86400)}d`;
}

type Filter = 'all' | 'note' | 'canvas';

const ALL_FILTERS = [
  { id: 'all', label: 'All' },
  { id: 'note', label: 'Note' },
  { id: 'canvas', label: 'Canvas' },
] as const;

export function RecentWidget({ data, onUpdateData, contextId }: WidgetProps & { data?: { filter?: Filter } }) {
  const recentEntityIds = useStore(s => s.recentEntityIds);
  const entities = useStore(s => s.entities);
  const spaces = useStore(s => s.spaces);
  /** Rows that came from the legacy `spaces` list (not real entities). */
  const isSpaceRow = (e: Entity) => spaces.some(s => s.id === e.id);
  const activeSpaceId = useStore(s => s.activeSpaceId);
  const setActiveEntityId = useStore(s => s.setActiveEntityId);
  const setActiveSpaceId = useStore(s => s.setActiveSpaceId);
  const addEntity = useStore(s => s.addEntity);
  const filter: Filter = data?.filter ?? 'all';

  const [mounted, setMounted] = useState(false);
  useEffect(() => {
    setMounted(true);
  }, []);

  const recentEntities = useMemo(() => {
    let list = recentEntityIds.map(id => {
      // Find in entities (pages, folders, etc.)
      const entity = entities.find(e => e.id === id);
      if (entity) return entity;
      // Find in spaces
      const workspace = spaces.find(w => w.id === id);
      if (workspace) {
        return {
          id: workspace.id,
          title: workspace.name,
          type: 'folder' as const,
          parentId: null,
          lastModified: workspace.createdAt || Date.now(),
          icon: workspace.icon,
          color: workspace.color,
          spaceId: workspace.id,
          syncMode: workspace.syncMode,
          pairedEntityId: null,
        } as Entity;
      }
      return null;
    }).filter((e): e is Entity => !!e);

    // Filter by activeSpaceId (space rows stay visible globally)
    const defaultSpace = spaces.find(s => s.isDefault);
    list = list.filter(e => {
      if (isSpaceRow(e)) return true;
      const entitySpaceId = e.spaceId || 'ws-personal';
      // Legacy 'ws-personal' entities visible in the default space
      if (entitySpaceId === 'ws-personal') {
        if (defaultSpace) return activeSpaceId === defaultSpace.id;
        return true;
      }
      return entitySpaceId === activeSpaceId;
    });

    if (contextId && contextId !== 'dashboard') {
      // Exclude space rows inside a specific folder dashboard to avoid self-listing
      list = list.filter(e => !isSpaceRow(e));

      list = list.filter(e => {
        let curr: Entity | undefined = e;
        const visited = new Set<string>();
        while (curr) {
          if (curr.id === contextId) return true;
          if (curr.spaceId === contextId) return true;
          if (curr.parentId) {
            if (visited.has(curr.parentId)) break;
            visited.add(curr.parentId);
            const parentEntityId: string = curr.parentId;
            curr = entities.find(p => p.id === parentEntityId);
          } else {
            break;
          }
        }
        return false;
      });
    }
    return list.filter(e => filter === 'all' || e.type === filter);
  }, [recentEntityIds, entities, spaces, filter, contextId]);

  const tabContainerRef = useRef<HTMLDivElement>(null);
  const [pillStyle, setPillStyle] = useState({ left: 3, width: 40 });

  useEffect(() => {
    if (!tabContainerRef.current) return;
    const measure = () => {
      const activeEl = tabContainerRef.current?.querySelector('[data-active="true"]') as HTMLElement;
      if (activeEl) {
        const next = { left: activeEl.offsetLeft, width: activeEl.offsetWidth };
        setPillStyle(prev =>
          prev.left === next.left && prev.width === next.width ? prev : next
        );
      }
    };

    measure();
    window.addEventListener('resize', measure);

    const observer = new ResizeObserver(measure);
    observer.observe(tabContainerRef.current);

    return () => {
      window.removeEventListener('resize', measure);
      observer.disconnect();
    };
  }, [filter]);

  if (!mounted) return null;

  return (
    <section className="bg-[var(--bone-2)] group/widget px-5 pb-5 pt-4 h-full flex flex-col">
      <div className="flex items-center justify-between mb-4 h-8 shrink-0 gap-2">
        <div className="flex items-center gap-2">
          <h2 className="text-[16px] font-widget-header font-semibold text-muted-foreground">Recent</h2>
        </div>
        {onUpdateData && (
          <div ref={tabContainerRef} className="relative flex items-center p-[3px] rounded-[9px] no-drag overflow-hidden w-fit" style={{ background: 'var(--slider-track)' }}>
            {/* Sliding pill */}
            <div
              className="absolute top-[3px] bottom-[3px] rounded-[6px] bg-[var(--slider-pill)] transition-all duration-300 ease-out"
              style={{
                left: `${pillStyle.left}px`,
                width: `${pillStyle.width}px`,
                boxShadow: 'var(--slider-pill-shadow)'
              }}
            />
            {ALL_FILTERS.map(f => (
              <div
                key={f.id}
                data-active={filter === f.id ? "true" : undefined}
                className="relative z-10 flex items-center justify-center px-3.5 group/tab shrink-0"
              >
                <button
                  onClick={() => onUpdateData({ ...data, filter: f.id })}
                  className={cn(
                    "flex items-center justify-center py-0.5 transition-colors duration-200 ease-in-out",
                    filter === f.id ? "text-[var(--bone-100)]" : "text-muted-foreground hover:text-[var(--bone-100)]"
                  )}
                >
                  <span className="text-[12px] font-semibold">{f.label}</span>
                </button>
              </div>
            ))}
          </div>
        )}
      </div>

      <div className="flex-1 overflow-y-auto no-scrollbar space-y-1">
        {recentEntities.length > 0 ? recentEntities.map(entity => {
          if (!entity) return null;
          const Icon = entity.icon ? getEntityIcon(entity.icon) : (() => {
            if (entity.type === 'note') return FileText;
            if (entity.type === 'canvas') return Frame;
            return Folder;
          })();
          const ws = entity.spaceId ? spaces.find(w => w.id === entity.spaceId) : null;
          return (
            <button key={entity.id} onClick={() => {
              if (isSpaceRow(entity)) {
                setActiveSpaceId(entity.id);
                setActiveEntityId(null);
              } else {
                if (entity.spaceId) {
                  setActiveSpaceId(entity.spaceId);
                }
                setActiveEntityId(entity.id);
              }
            }}
              className="w-full flex items-center gap-2 px-3.5 py-2 rounded-[11px] text-[var(--bone-70)] hover:text-[var(--bone-100)] hover:bg-[var(--hover-bg)] transition-all duration-200 ease-in-out group/item text-left text-[15px]">
              <div className="w-4 shrink-0 flex items-center justify-center text-[var(--bone-100)] opacity-30 group-hover/item:opacity-100 transition-opacity duration-200 ease-in-out">
                <Icon strokeWidth={2} className="w-[18px] h-[18px]" />
              </div>
              <div className="flex-1 min-w-0">
                <div className="text-[14px] leading-snug truncate text-[var(--bone-100)]">{stripHtml(entity.title || '')}</div>
                <div className="text-[11px] text-[var(--bone-30)] flex items-center gap-1">
                  {isSpaceRow(entity) ? (
                    <span>Space</span>
                  ) : (
                    <>
                      <span>{formatAge(entity.lastModified)} ago</span>
                      {ws && <><span>·</span><span className="truncate max-w-[80px]">{ws.name}</span></>}
                    </>
                  )}
                </div>
              </div>
              <ChevronRight strokeWidth={2} className="w-4 h-4 text-[var(--bone-30)] opacity-0 group-hover/item:opacity-100 group-hover/item:translate-x-0.5 transition-all duration-200 ease-in-out" />
            </button>
          );
        }) : (
          <div className="h-full flex flex-col items-center justify-center gap-3 p-4 bg-[var(--bone-3)] rounded-[9px] min-h-[140px] transition-all duration-300">
            <div className="text-center max-w-[320px]">
              <p className="text-[17px] font-semibold text-bone-100 opacity-40">No recent activities</p>
              <p className="text-[13px] text-bone-70 opacity-25 mt-1 leading-snug text-balance">Pages you create or edit will show up here for quick access.</p>
            </div>
            <button
              onClick={() => {
                const newId = generateId();
                addEntity({
                  id: newId,
                  title: 'Untitled Note',
                  type: 'note',
                  parentId: null,
                  lastModified: Date.now(),
                });
                setActiveEntityId(newId);
              }}
              className="mt-2 flex items-center gap-1 px-[15px] py-2 rounded-[9px] bg-[var(--bone-5)] text-[var(--bone-70)] hover:bg-[var(--bone-10)] hover:text-[var(--bone-100)] text-[13px] font-medium transition-all duration-300"
            >
              + New Item
            </button>
          </div>
        )}
      </div>
    </section>
  );
}