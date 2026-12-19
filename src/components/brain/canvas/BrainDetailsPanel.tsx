"use client";

import { useMemo } from 'react';
import { cn } from '@/lib/utils';
import { ChevronRight, FileText, Link2, Unlink } from 'lucide-react';
import { Tooltip } from '@/components/layout/Tooltip';
import type { BrainCanvasEdge, BrainCanvasNode } from './useBrainData';
import { DetailsMode, type DetailsNodeDisplay, type BrainTagOption } from './DetailsMode';
import { ConnectionsMode } from './ConnectionsMode';

export interface BrainDetailsPanelProps {
  mode: 'details' | 'connections';
  focusedNodeId: string;
  /** When set, connections mode renders just this edge's two endpoints. */
  pairEdge?: BrainCanvasEdge | null;
  selectedNodeIds: string[];
  nodes: BrainCanvasNode[];
  edges: BrainCanvasEdge[];
  perNodeTokens: Record<string, number>;
  perNodeCap: number;
  getDisplay: (nodeId: string) => DetailsNodeDisplay | null;
  workspaceOptions: { id: string; title: string }[];
  knownTags?: BrainTagOption[];
  onClose: () => void;
  onFocusNode: (id: string) => void;
  onOpenEditor: (refId: string) => void;
  onSetMode: (m: 'details' | 'connections') => void;
  onStartConnectFrom: (nodeId: string) => void;
  onConnect: (fromId: string, toId: string) => void;
  onUpdateEdgeLabel: (edgeId: string, label: string) => void;
  onBreakEdge: (edgeId: string) => void;
  onUpdateTitle: (nodeId: string, title: string) => void;
  onUpdatePriority: (nodeId: string, priority: number) => void;
  onMoveToWorkspace: (nodeId: string, workspaceId: string | null) => void;
  onSetBrainOnly?: (nodeId: string, brainOnly: boolean) => void;
  onUpdateTag?: (nodeId: string, tag: { tag_color: string | null; tag_name: string | null }) => void;
  onUpdateLifecycle?: (nodeId: string, life: { active_from: string | null; active_until: string | null }) => void;
  onEditWorkspaceDescription?: (nodeId: string) => void;
  className?: string;
}

/** Shared card chrome: the main panel and each selected-node card are separate
 *  floating panels stacked in a transparent column, per the approved mockup.
 *  1px border (not outline): outline gets painted over by opaque child fills. */
const cardChrome = cn(
  "canvas-floating-panel bg-[var(--app-panel)] backdrop-blur-xl",
  "border border-[var(--bone-12)]",
  "shadow-[0_12px_40px_rgba(0,0,0,0.35)]"
);

/** One other-selected node as its own floating card.
 *  - Whole-card hover highlights the row (bg → --card-bg) and shows the chevron.
 *  - The action button (blue connect / red detach) lies underneath at full
 *    height; hovering the card's RIGHT zone shrinks the row to reveal it.
 *  - The underneath button is rectangular and opacity-0 until the zone hover,
 *    so no colored sliver peeks at the rounded corners while covered. */
function SelectedNodeCard({
  id,
  display,
  isLinked,
  onFocus,
  onAction,
}: {
  id: string;
  display: DetailsNodeDisplay;
  isLinked: boolean;
  onFocus: (id: string) => void;
  /** Connect (unlinked) or break (linked), resolved by the parent. */
  onAction: () => void;
}) {
  return (
    <div
      className={cn(cardChrome, "group shrink-0 rounded-[14px] relative h-12 overflow-hidden")}
      onPointerDown={e => e.stopPropagation()}
      onMouseDown={e => e.stopPropagation()}
      onClick={e => e.stopPropagation()}
    >
      {/* Right hot zone: hovering it reveals the action button; clicking fires it. */}
      <Tooltip content={isLinked ? 'Break connection' : 'Connect'}>
        <button
          type="button"
          onClick={onAction}
          className="peer/zone absolute right-0 top-0 bottom-0 w-11 z-20 bg-transparent border-none outline-none cursor-pointer"
          aria-label={isLinked ? 'Break connection' : 'Connect'}
        />
      </Tooltip>
      {/* Action button underneath: right-anchored and rectangular — it must
          never extend under the cover's LEFT rounded corners, or the color
          peeks through the corner notches when revealed. */}
      <div
        aria-hidden
        className={cn(
          "absolute top-0 bottom-0 right-0 w-14 flex items-center justify-end pr-3.5",
          "opacity-0 peer-hover/zone:opacity-100 transition-opacity duration-100",
          isLinked ? "bg-[#E85A5A]" : "bg-[var(--brand-blue)]"
        )}
      >
        {isLinked
          ? <Unlink className="w-4 h-4 text-white" strokeWidth={2} />
          : <Link2 className="w-4 h-4 text-white" strokeWidth={2} />}
      </div>
      {/* Cover row: full width; shrinks from the right on zone hover. Radius
          13px = parent's 14px minus its 1px border, so the corners match the
          parent clip exactly. */}
      <div
        className={cn(
          "relative z-10 flex items-center h-full pl-3.5 pr-9 rounded-[12px]",
          "bg-[var(--app-panel)] group-hover:bg-[var(--card-bg)]",
          "transition-[width,background-color] duration-150 ease-out w-full peer-hover/zone:w-[calc(100%-44px)] peer-hover/zone:pr-3.5"
        )}
      >
        <button
          type="button"
          onClick={() => onFocus(id)}
          className="flex-1 min-w-0 h-full flex items-center gap-2.5 text-left border-none outline-none bg-transparent"
        >
          <span className="w-4 h-4 shrink-0 text-[var(--bone-100)] opacity-60 flex items-center justify-center [&_svg]:w-4 [&_svg]:h-4">
            {display.typeIcon ?? <FileText className="w-4 h-4" strokeWidth={1.75} />}
          </span>
          <span className="font-serif text-[15px] text-[var(--bone-90)] truncate">
            {display.title}
          </span>
        </button>
      </div>
      {/* Right icon slot: FIXED in place (does not shrink with the cover).
          Linked: the attached icon sits exactly where the red detach icon
          appears — zone hover hides it as the reveal swaps them in place.
          Unlinked: chevron on hover, also hidden during reveal. */}
      <span
        className={cn(
          "absolute right-[14px] top-1/2 -translate-y-1/2 z-[15] pointer-events-none transition-opacity duration-100",
          isLinked
            ? "text-[var(--bone-100)] opacity-60 peer-hover/zone:opacity-0"
            : "text-[var(--bone-100)] opacity-0 group-hover:opacity-30 peer-hover/zone:opacity-0"
        )}
      >
        {isLinked
          ? <Link2 className="w-4 h-4" strokeWidth={2} />
          : <ChevronRight className="w-4 h-4" strokeWidth={2} />}
      </span>
    </div>
  );
}

export function BrainDetailsPanel({
  mode,
  focusedNodeId,
  pairEdge = null,
  selectedNodeIds,
  nodes,
  edges,
  perNodeTokens,
  perNodeCap,
  getDisplay,
  workspaceOptions,
  knownTags,
  onClose,
  onFocusNode,
  onOpenEditor,
  onSetMode,
  onStartConnectFrom,
  onConnect,
  onUpdateEdgeLabel,
  onBreakEdge,
  onUpdateTitle,
  onUpdatePriority,
  onMoveToWorkspace,
  onSetBrainOnly,
  onUpdateTag,
  onUpdateLifecycle,
  onEditWorkspaceDescription,
  className,
}: BrainDetailsPanelProps) {
  // Edge (if any) between the focused node and each other node, for detach.
  const edgeByOtherId = useMemo(() => {
    const map = new Map<string, BrainCanvasEdge>();
    for (const e of edges) {
      if (e.from_node === focusedNodeId) map.set(e.to_node, e);
      else if (e.to_node === focusedNodeId) map.set(e.from_node, e);
    }
    return map;
  }, [edges, focusedNodeId]);

  // Details mode: every other selected node, connected-to-focused first.
  // Connections mode: only the not-yet-connected ones (connected nodes are
  // already in the chain inside the panel).
  const otherCards = useMemo(() => {
    if (pairEdge) return []; // pair view: just the edge's two endpoints, nothing below
    const others = selectedNodeIds.filter(id => id !== focusedNodeId);
    if (mode === 'connections') return others.filter(id => !edgeByOtherId.has(id));
    return [
      ...others.filter(id => edgeByOtherId.has(id)),
      ...others.filter(id => !edgeByOtherId.has(id)),
    ];
  }, [selectedNodeIds, focusedNodeId, edgeByOtherId, mode, pairEdge]);

  return (
    /* Transparent layout column — no overflow clipping here, so card shadows
       render fully. The main card scrolls its own content instead. */
    <div className={cn("w-[320px] select-none flex flex-col gap-3", className)}>
      {/* Main panel — its own card */}
      <div
        className={cn(
          cardChrome,
          "shrink-0 rounded-[16px] max-h-[min(600px,calc(100vh-160px))] overflow-y-auto"
        )}
        onPointerDown={e => e.stopPropagation()}
        onMouseDown={e => e.stopPropagation()}
        onClick={e => e.stopPropagation()}
      >
        {mode === 'details' ? (
          <DetailsMode
            focusedNodeId={focusedNodeId}
            nodes={nodes}
            edges={edges}
            perNodeTokens={perNodeTokens}
            perNodeCap={perNodeCap}
            getDisplay={getDisplay}
            workspaceOptions={workspaceOptions}
            knownTags={knownTags}
            onClose={onClose}
            onOpenEditor={onOpenEditor}
            onSetMode={onSetMode}
            onUpdateTitle={onUpdateTitle}
            onUpdatePriority={onUpdatePriority}
            onMoveToWorkspace={onMoveToWorkspace}
            onSetBrainOnly={onSetBrainOnly}
            onUpdateTag={onUpdateTag}
            onUpdateLifecycle={onUpdateLifecycle}
            onEditWorkspaceDescription={onEditWorkspaceDescription}
          />
        ) : (
          <ConnectionsMode
            focusedNodeId={focusedNodeId}
            pairEdge={pairEdge}
            edges={edges}
            getDisplay={getDisplay}
            onClose={onClose}
            onFocusNode={onFocusNode}
            onSetMode={onSetMode}
            onStartConnectFrom={onStartConnectFrom}
            onUpdateEdgeLabel={onUpdateEdgeLabel}
            onBreakEdge={onBreakEdge}
          />
        )}
      </div>

      {/* Other selected nodes — each a separate floating card below the panel */}
      {otherCards.map(id => {
        const d = getDisplay(id);
        if (!d) return null;
        const edge = edgeByOtherId.get(id);
        return (
          <SelectedNodeCard
            key={id}
            id={id}
            display={d}
            isLinked={!!edge}
            onFocus={onFocusNode}
            onAction={() => {
              if (edge) onBreakEdge(edge.id);
              else onConnect(focusedNodeId, id);
            }}
          />
        );
      })}
    </div>
  );
}
