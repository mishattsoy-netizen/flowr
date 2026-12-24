'use client';

import React, { createContext, useContext, useCallback, useRef, useState, useEffect, useMemo } from 'react';
import { useStore } from '@/data/store';

interface TooltipOverlayContextValue {
  isSuppressed: boolean;
  /** True while a pointer drag (custom handle drag, text selection, resize) is in progress. */
  isPointerDragging: boolean;
  registerOverlay: (id: string) => void;
  unregisterOverlay: (id: string) => void;
}

const TooltipOverlayContext = createContext<TooltipOverlayContextValue>({
  isSuppressed: false,
  isPointerDragging: false,
  registerOverlay: () => {},
  unregisterOverlay: () => {},
});

export function useTooltipOverlay() {
  return useContext(TooltipOverlayContext);
}

/**
 * Register an overlay ID while `active` is true. The overlay is unregistered
 * when `active` becomes false or the component unmounts.
 */
export function useTooltipSuppression(active: boolean) {
  const { registerOverlay, unregisterOverlay } = useTooltipOverlay();
  const idRef = useRef<string>('');

  useEffect(() => {
    if (active) {
      if (!idRef.current) {
        idRef.current = `overlay-${Math.random().toString(36).slice(2, 9)}`;
      }
      registerOverlay(idRef.current);
      return () => unregisterOverlay(idRef.current);
    }
  }, [active, registerOverlay, unregisterOverlay]);
}

export function TooltipOverlayProvider({ children }: { children: React.ReactNode }) {
  const [overlayIds, setOverlayIds] = useState<Set<string>>(new Set());
  const [pointerDragging, setPointerDragging] = useState(false);

  // Global drag detection: while the primary button is held and the pointer moves >4px,
  // suppress every tooltip (including ones marked ignoreSuppression) until release.
  useEffect(() => {
    let down = false;
    let startX = 0;
    let startY = 0;
    const reset = () => {
      down = false;
      setPointerDragging(false);
    };
    const onDown = (e: MouseEvent) => {
      if (e.button !== 0) return;
      down = true;
      startX = e.clientX;
      startY = e.clientY;
    };
    const onMove = (e: MouseEvent) => {
      if (!down) return;
      if ((e.buttons & 1) === 0) {
        reset();
        return;
      }
      if (Math.hypot(e.clientX - startX, e.clientY - startY) > 4) {
        setPointerDragging(true);
      }
    };
    const onDragStart = () => setPointerDragging(true);
    const onDragEnd = () => setPointerDragging(false);
    window.addEventListener('mousedown', onDown, true);
    window.addEventListener('mousemove', onMove, true);
    window.addEventListener('mouseup', reset, true);
    window.addEventListener('blur', reset);
    document.addEventListener('dragstart', onDragStart, true);
    document.addEventListener('dragend', onDragEnd, true);
    document.addEventListener('drop', onDragEnd, true);
    return () => {
      window.removeEventListener('mousedown', onDown, true);
      window.removeEventListener('mousemove', onMove, true);
      window.removeEventListener('mouseup', reset, true);
      window.removeEventListener('blur', reset);
      document.removeEventListener('dragstart', onDragStart, true);
      document.removeEventListener('dragend', onDragEnd, true);
      document.removeEventListener('drop', onDragEnd, true);
    };
  }, []);

  // Auto-track global store overlays (modals, context menus)
  const modal = useStore(s => s.modal);
  const contextMenu = useStore(s => s.contextMenu);
  const taskContextMenu = useStore(s => s.taskContextMenu);
  const hasGlobalOverlay = !!(modal || contextMenu || taskContextMenu);

  useEffect(() => {
    if (hasGlobalOverlay) {
      setOverlayIds(prev => new Set(prev).add('__global__'));
      return () => {
        setOverlayIds(prev => {
          const next = new Set(prev);
          next.delete('__global__');
          return next;
        });
      };
    }
  }, [hasGlobalOverlay]);

  const registerOverlay = useCallback((id: string) => {
    setOverlayIds(prev => new Set(prev).add(id));
  }, []);

  const unregisterOverlay = useCallback((id: string) => {
    setOverlayIds(prev => {
      const next = new Set(prev);
      next.delete(id);
      return next;
    });
  }, []);

  const value = useMemo<TooltipOverlayContextValue>(() => ({
    isSuppressed: overlayIds.size > 0,
    isPointerDragging: pointerDragging,
    registerOverlay,
    unregisterOverlay,
  }), [overlayIds.size, pointerDragging, registerOverlay, unregisterOverlay]);

  return (
    <TooltipOverlayContext.Provider value={value}>
      {children}
    </TooltipOverlayContext.Provider>
  );
}
