"use client";

import { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import type { Editor } from '@tiptap/react';
import type { Node as ProseMirrorNode } from '@tiptap/pm/model';
import {
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  Check,
  ChevronRight,
  Plus,
  Table as TableIcon,
  Trash2,
} from 'lucide-react';
import { cn } from '@/lib/utils';
import { MenuSection, usePopupLayer } from '@/components/ui/menu';
import { Tooltip } from '@/components/layout/Tooltip';

interface CellRef {
  table: HTMLTableElement;
  row: number;
  col: number;
}

interface TableGeometry {
  cell: CellRef;
  source: 'hover' | 'caret';
  tableRect: DOMRect;
  wrapperRect: DOMRect;
  rowRect: DOMRect;
  colRect: DOMRect;
  cellRect: DOMRect;
  clippedColLeft: number;
  clippedColWidth: number;
  rowCount: number;
  colCount: number;
}

type HandleKind = 'row' | 'col';

interface DragState {
  kind: HandleKind;
  from: number;
  target: number;
  place: 'before' | 'after';
  x: number;
  y: number;
}

interface MenuState {
  kind: HandleKind;
  index: number;
  table: HTMLTableElement;
  x: number;
  y: number;
  rowCount: number;
  colCount: number;
  canUp: boolean;
  canDown: boolean;
  /** True when the menu flipped above its trigger, so it rises up instead of dropping down. */
  up: boolean;
}

interface TableSettingsState {
  table: HTMLTableElement;
  x: number;
  y: number;
  sub: 'align' | 'borders' | null;
  /** True when the menu flipped above the settings button (left-aligned, rises up). */
  up: boolean;
}

interface TableDragState {
  lineY: number;
  left: number;
  width: number;
  dim: { left: number; top: number; width: number; height: number } | null;
}

interface ResizeStrip {
  table: HTMLTableElement;
  colIndex: number;
  left: number;
  top: number;
  height: number;
}

interface ResizeDrag {
  table: HTMLTableElement;
  colIndex: number;
  startX: number;
  initialWidths: number[];
  availableWidth: number;
}

interface TableMenuItem {
  id: string;
  label: string;
  icon: typeof ArrowUp;
  disabled: boolean;
  danger?: boolean;
}

const clamp = (v: number, min: number, max: number) => Math.min(Math.max(v, min), max);
const HIT = 'td, th';
const MIN_COL_WIDTH = 80;
const RESIZE_HIT_PX = 6;
const RESIZE_STRIP_DELAY_MS = 150;
const CHROME_MARGIN = { left: 56, right: 60, top: 42, bottom: 56 };
const DRAG_CURSOR_CLASSES = [
  'flowr-cursor-row-drag',
  'flowr-cursor-col-drag',
  'flowr-cursor-col-resize',
];

function setDragCursor(kind: HandleKind | 'resize' | null): void {
  const cl = document.documentElement.classList;
  for (const name of DRAG_CURSOR_CLASSES) cl.remove(name);
  if (kind === 'row') cl.add('flowr-cursor-row-drag');
  else if (kind === 'col') cl.add('flowr-cursor-col-drag');
  else if (kind === 'resize') cl.add('flowr-cursor-col-resize');
}

function cellRefFromElement(el: Element | null): CellRef | null {
  const cell = (el?.closest?.(HIT) as HTMLTableCellElement | null) ?? null;
  if (!cell || !cell.isConnected) return null;
  const table = cell.closest('table') as HTMLTableElement | null;
  const rowEl = cell.parentElement as HTMLTableRowElement | null;
  if (!table || !rowEl || !table.isConnected) return null;
  const row = Array.from(table.rows).indexOf(rowEl);
  const col = Array.from(rowEl.cells).indexOf(cell);
  if (row < 0 || col < 0) return null;
  return { table, row, col };
}

function validCell(ref: CellRef | null): CellRef | null {
  if (!ref || !ref.table.isConnected) return null;
  const row = ref.table.rows[ref.row];
  if (!row || !row.cells[ref.col]?.isConnected) return null;
  return ref;
}

function wrapperFor(table: HTMLTableElement): HTMLElement | null {
  return (table.closest('.tableWrapper') as HTMLElement | null) ?? null;
}

function geometryFor(ref: CellRef): TableGeometry | null {
  const cellRef = validCell(ref);
  if (!cellRef) return null;
  const { table, row, col } = cellRef;
  const rowEl = table.rows[row];
  const cellEl = rowEl.cells[col];
  const tableRect = table.getBoundingClientRect();
  const wrapperEl = wrapperFor(table);
  const wrapperRect = wrapperEl ? wrapperEl.getBoundingClientRect() : tableRect;
  const rowRect = rowEl.getBoundingClientRect();
  const cellRect = cellEl.getBoundingClientRect();
  const firstRowCell = table.rows[0]?.cells[col] ?? cellEl;
  const colRect = firstRowCell.getBoundingClientRect();
  const left = Math.max(colRect.left, wrapperRect.left + 1);
  const right = Math.min(colRect.right, wrapperRect.right - 1);
  return {
    cell: cellRef,
    source: 'hover',
    tableRect,
    wrapperRect,
    rowRect,
    colRect,
    cellRect,
    clippedColLeft: left,
    clippedColWidth: Math.max(0, right - left),
    rowCount: table.rows.length,
    colCount: rowEl.cells.length,
  };
}

function activeCellRef(editor: Editor): CellRef | null {
  const sel = window.getSelection();
  const node = sel?.anchorNode;
  if (!node) return null;
  const el =
    node.nodeType === Node.ELEMENT_NODE ? (node as Element) : node.parentElement;
  if (!el || !editor.view.dom.contains(el)) return null;
  return cellRefFromElement(el);
}

function tableInfo(editor: Editor, tableEl: HTMLTableElement) {
  // Nested tables aren't supported; map the DOM table to its top-level document node.
  const domTables = Array.from(editor.view.dom.querySelectorAll('table'));
  const domIndex = domTables.indexOf(tableEl);
  if (domIndex < 0) return null;
  let seen = 0;
  let pos = 0;
  let blockIndex = -1;
  for (let i = 0; i < editor.state.doc.childCount; i++) {
    const node = editor.state.doc.child(i);
    if (node.type.name === 'table') {
      if (seen === domIndex) {
        blockIndex = i;
        return { pos, node, index: domIndex, blockIndex };
      }
      seen++;
    }
    pos += node.nodeSize;
  }
  return null;
}

function tableBlockBounds(editor: Editor, tableEl: HTMLTableElement) {
  const info = tableInfo(editor, tableEl);
  if (!info) return { canUp: false, canDown: false };
  return {
    canUp: info.blockIndex > 0,
    canDown: info.blockIndex < editor.state.doc.childCount - 1,
  };
}

/** Put the caret in the first paragraph of a table cell (row/col by visual DOM index). */
export function selectTableCell(
  editor: Editor,
  tableEl: HTMLTableElement,
  rowIndex: number,
  colIndex: number,
): boolean {
  const info = tableInfo(editor, tableEl);
  if (!info) return false;
  const { node, pos } = info;
  const row = clamp(rowIndex, 0, node.childCount - 1);
  const rowNode = node.child(row);
  const col = clamp(colIndex, 0, rowNode.childCount - 1);
  let rowOffset = 0;
  for (let i = 0; i < row; i++) rowOffset += node.child(i).nodeSize;
  let cellOffset = 0;
  for (let i = 0; i < col; i++) cellOffset += rowNode.child(i).nodeSize;
  // table open + row open + cell open + paragraph open
  const inside = pos + 4 + rowOffset + cellOffset;
  editor.chain().focus().setTextSelection(inside).run();
  return true;
}

function applyColumnWidths(editor: Editor, tableEl: HTMLTableElement, widths: number[]): void {
  const info = tableInfo(editor, tableEl);
  if (!info) return;
  const tr = editor.state.tr;
  let rowPos = info.pos + 1;
  let changed = false;
  info.node.forEach((row) => {
    let cellPos = rowPos + 1;
    row.forEach((cell, _offset, cellIndex) => {
      const w = widths[cellIndex];
      if (typeof w === 'number' && Number.isFinite(w)) {
        const rounded = Math.max(MIN_COL_WIDTH, Math.round(w));
        const cur = Array.isArray(cell.attrs.colwidth) ? cell.attrs.colwidth[0] : null;
        if (cur !== rounded) {
          tr.setNodeMarkup(cellPos, undefined, { ...cell.attrs, colwidth: [rounded] });
          changed = true;
        }
      }
      cellPos += cell.nodeSize;
    });
    rowPos += row.nodeSize;
  });
  if (changed) editor.view.dispatch(tr);
}

function reorderTable(
  editor: Editor,
  tableEl: HTMLTableElement,
  kind: HandleKind,
  from: number,
  to: number,
): boolean {
  if (from === to) return false;
  const info = tableInfo(editor, tableEl);
  if (!info) return false;
  const rows: import('@tiptap/pm/model').Node[] = [];
  info.node.forEach((row) => rows.push(row));

  if (kind === 'row') {
    if (from < 0 || from >= rows.length || to < 0 || to >= rows.length) return false;
    const [moved] = rows.splice(from, 1);
    rows.splice(to, 0, moved);
  } else {
    if (rows.length === 0) return false;
    const firstRowCells = rows[0].childCount;
    if (from < 0 || from >= firstRowCells || to < 0 || to >= firstRowCells) return false;
    for (let r = 0; r < rows.length; r++) {
      const cells: import('@tiptap/pm/model').Node[] = [];
      rows[r].forEach((c) => cells.push(c));
      if (cells.length <= Math.max(from, to)) continue;
      const [moved] = cells.splice(from, 1);
      cells.splice(to, 0, moved);
      rows[r] = rows[r].type.create(rows[r].attrs, cells, rows[r].marks);
    }
  }

  const newTable = info.node.type.create(info.node.attrs, rows, info.node.marks);
  const tr = editor.state.tr.replaceWith(info.pos, info.pos + info.node.nodeSize, newTable);
  editor.view.dispatch(tr.scrollIntoView());
  const domIndex = info.index;
  requestAnimationFrame(() => {
    const newEl = editor.view.dom.querySelectorAll('table')[domIndex] as
      | HTMLTableElement
      | undefined;
    if (!newEl) return;
    if (kind === 'row') selectTableCell(editor, newEl, to, 0);
    else selectTableCell(editor, newEl, 0, to);
  });
  return true;
}

function moveTableBlock(editor: Editor, tableEl: HTMLTableElement, direction: 'up' | 'down'): boolean {
  const info = tableInfo(editor, tableEl);
  if (!info) return false;
  const { doc } = editor.state;
  const idx = info.blockIndex;
  if (direction === 'up') {
    if (idx <= 0) return false;
    const prev = doc.child(idx - 1);
    const prevPos = info.pos - prev.nodeSize;
    const tr = editor.state.tr.replaceWith(prevPos, info.pos + info.node.nodeSize, [
      info.node,
      prev,
    ]);
    editor.view.dispatch(tr.scrollIntoView());
  } else {
    if (idx >= doc.childCount - 1) return false;
    const next = doc.child(idx + 1);
    const tr = editor.state.tr.replaceWith(
      info.pos,
      info.pos + info.node.nodeSize + next.nodeSize,
      [next, info.node],
    );
    editor.view.dispatch(tr.scrollIntoView());
  }
  const newBlockIndex = direction === 'up' ? idx - 1 : idx + 1;
  let domIndex = 0;
  const nextDoc = editor.state.doc;
  for (let i = 0; i < newBlockIndex; i++) {
    if (nextDoc.child(i).type.name === 'table') domIndex++;
  }
  requestAnimationFrame(() => {
    const newEl = editor.view.dom.querySelectorAll('table')[domIndex] as
      | HTMLTableElement
      | undefined;
    if (newEl) selectTableCell(editor, newEl, 0, 0);
  });
  return true;
}

function menuItemRows(
  kind: HandleKind,
  index: number,
  rowCount: number,
  colCount: number,
): TableMenuItem[] {
  const items: TableMenuItem[] =
    kind === 'row'
      ? [
          { id: 'row-above', label: 'Insert row above', icon: ArrowUp, disabled: false },
          { id: 'row-below', label: 'Insert row below', icon: ArrowDown, disabled: false },
          { id: 'row-up', label: 'Move row up', icon: ArrowUp, disabled: index <= 0 },
          { id: 'row-down', label: 'Move row down', icon: ArrowDown, disabled: index >= rowCount - 1 },
          { id: 'delete-row', label: 'Delete row', icon: Trash2, danger: true, disabled: rowCount <= 1 },
        ]
      : [
          { id: 'col-left', label: 'Insert column left', icon: ArrowLeft, disabled: false },
          { id: 'col-right', label: 'Insert column right', icon: ArrowRight, disabled: false },
          { id: 'col-up', label: 'Move column left', icon: ArrowLeft, disabled: index <= 0 },
          { id: 'col-down', label: 'Move column right', icon: ArrowRight, disabled: index >= colCount - 1 },
          { id: 'delete-col', label: 'Delete column', icon: Trash2, danger: true, disabled: colCount <= 1 },
        ];
  return items;
}

function detectColumnBorder(ev: MouseEvent, tableEl: HTMLTableElement) {
  const wrapperEl = wrapperFor(tableEl);
  if (!wrapperEl) return null;
  const wRect = wrapperEl.getBoundingClientRect();
  if (ev.clientY < wRect.top - 2 || ev.clientY > wRect.bottom + 2) return null;
  if (ev.clientX < wRect.left - 2 || ev.clientX > wRect.right + 2) return null;
  const firstRow = tableEl.rows[0];
  if (!firstRow) return null;
  for (let i = 0; i < firstRow.cells.length; i++) {
    const rect = firstRow.cells[i].getBoundingClientRect();
    const borderX = rect.right;
    if (borderX < wRect.left - 1 || borderX > wRect.right + 3) continue;
    if (Math.abs(ev.clientX - borderX) <= RESIZE_HIT_PX) {
      return { table: tableEl, wrapperEl, colIndex: i, borderX };
    }
  }
  return null;
}

function isNearChrome(x: number, y: number, geo: TableGeometry): boolean {
  const w = geo.wrapperRect;
  return (
    x >= w.left - CHROME_MARGIN.left &&
    x <= w.right + CHROME_MARGIN.right &&
    y >= w.top - CHROME_MARGIN.top &&
    y <= w.bottom + CHROME_MARGIN.bottom
  );
}

/**
 * Find the insertion slot under the pointer, even when the pointer is outside the table:
 * above/left of the first row/column inserts before it, below/right of the last inserts after it.
 */
function computeDropTarget(
  ev: { clientX: number; clientY: number },
  table: HTMLTableElement,
  kind: HandleKind,
): { target: number; place: 'before' | 'after' } | null {
  const rows = Array.from(table.rows);
  if (!rows.length) return null;
  if (kind === 'row') {
    const rects = rows.map((row) => row.getBoundingClientRect());
    const y = ev.clientY;
    if (y <= rects[0].top) return { target: 0, place: 'before' };
    if (y >= rects[rects.length - 1].bottom) {
      return { target: rects.length - 1, place: 'after' };
    }
    for (let i = 0; i < rects.length; i++) {
      const rect = rects[i];
      if (y <= rect.bottom) {
        return { target: i, place: y < rect.top + rect.height / 2 ? 'before' : 'after' };
      }
    }
    return { target: rects.length - 1, place: 'after' };
  }
  const cells = Array.from(rows[0].cells);
  if (!cells.length) return null;
  const rects = cells.map((cell) => cell.getBoundingClientRect());
  const x = ev.clientX;
  if (x <= rects[0].left) return { target: 0, place: 'before' };
  if (x >= rects[rects.length - 1].right) {
    return { target: rects.length - 1, place: 'after' };
  }
  for (let i = 0; i < rects.length; i++) {
    const rect = rects[i];
    if (x <= rect.right) {
      return { target: i, place: x < rect.left + rect.width / 2 ? 'before' : 'after' };
    }
  }
  return { target: rects.length - 1, place: 'after' };
}

/** Find the nearest cell in a table whose halo (handles / + buttons area) contains the pointer. */
function nearestCellRefNear(dom: HTMLElement, x: number, y: number): CellRef | null {
  let best: { table: HTMLTableElement; wrapper: DOMRect; dist: number } | null = null;
  const tables = Array.from(dom.querySelectorAll('table')) as HTMLTableElement[];
  for (const table of tables) {
    const wrapper = wrapperFor(table);
    if (!wrapper) continue;
    const rect = wrapper.getBoundingClientRect();
    if (
      x < rect.left - CHROME_MARGIN.left ||
      x > rect.right + CHROME_MARGIN.right ||
      y < rect.top - CHROME_MARGIN.top ||
      y > rect.bottom + CHROME_MARGIN.bottom
    ) {
      continue;
    }
    const dx = x < rect.left ? rect.left - x : x > rect.right ? x - rect.right : 0;
    const dy = y < rect.top ? rect.top - y : y > rect.bottom ? y - rect.bottom : 0;
    const dist = dx + dy;
    if (!best || dist < best.dist) best = { table, wrapper: rect, dist };
  }
  if (!best) return null;
  const { table, wrapper: rect } = best;
  const rows = Array.from(table.rows);
  if (!rows.length) return null;
  let row = 0;
  let bestDy = Infinity;
  rows.forEach((rowEl, i) => {
    const r = rowEl.getBoundingClientRect();
    const center = r.top + r.height / 2;
    const d = y < r.top ? r.top - y : y > r.bottom ? y - r.bottom : Math.abs(y - center) * 0.01;
    if (d < bestDy) {
      bestDy = d;
      row = i;
    }
  });
  const cells = Array.from(rows[0].cells);
  if (!cells.length) return null;
  let col = 0;
  let bestDx = Infinity;
  cells.forEach((cell, i) => {
    const r = cell.getBoundingClientRect();
    const center = r.left + r.width / 2;
    const d = x < r.left ? r.left - x : x > r.right ? x - r.right : Math.abs(x - center) * 0.01;
    if (d < bestDx) {
      bestDx = d;
      col = i;
    }
  });
  void rect;
  return validCell({ table, row, col });
}

/** Three dots — horizontal pill with a dot row for columns, vertical pill with a dot column for rows. */
function HandleGlyph({ orientation }: { orientation: 'column' | 'row' }) {
  return (
    <span
      className={cn('flex items-center', orientation === 'column' ? 'gap-[3px]' : 'flex-col gap-[3px]')}
      aria-hidden
    >
      <span className="h-[3px] w-[3px] rounded-full bg-current" />
      <span className="h-[3px] w-[3px] rounded-full bg-current" />
      <span className="h-[3px] w-[3px] rounded-full bg-current" />
    </span>
  );
}

export function TableChrome({ editor }: { editor: Editor }) {
  const [geo, setGeo] = useState<TableGeometry | null>(null);
  const [chromeVisible, setChromeVisible] = useState(false);
  const [dragging, setDragging] = useState<DragState | null>(null);
  const [menu, setMenu] = useState<MenuState | null>(null);
  const [settingsMenu, setSettingsMenu] = useState<TableSettingsState | null>(null);
  const [settingsSubPos, setSettingsSubPos] = useState<{ left: number; top: number } | null>(null);
  // One floating popup at a time — opening a table menu closes any other open popup.
  usePopupLayer(menu !== null, () => setMenu(null));
  usePopupLayer(settingsMenu !== null, () => setSettingsMenu(null));

  // Table settings submenu: anchor to the hovered row, flush with the parent menu (same rule as
  // every other submenu), clamped inside the viewport.
  useEffect(() => {
    const sub = settingsMenu?.sub;
    if (!sub || !settingsMenu) { setSettingsSubPos(null); return; }
    const menuEl = settingsMenuRef.current;
    const row = menuEl?.querySelector<HTMLElement>(`[data-settings-row="${sub}"]`);
    if (!menuEl || !row) return;
    const width = 160;
    const flip = settingsMenu.x + menuEl.offsetWidth - 4 + width > window.innerWidth - 8;
    const left = flip
      ? Math.max(8, settingsMenu.x + 4 - width)
      : settingsMenu.x + menuEl.offsetWidth - 4;
    const top = Math.max(8, Math.min(
      settingsMenu.y + row.offsetTop - 4,
      window.innerHeight - 120,
    ));
    setSettingsSubPos({ left, top });
  }, [settingsMenu]);
  const [tableDrag, setTableDrag] = useState<TableDragState | null>(null);
  const [cornerHot, setCornerHot] = useState(false);
  const [resizeStrip, setResizeStrip] = useState<ResizeStrip | null>(null);
  const [resizing, setResizing] = useState(false);

  const geoRef = useRef<TableGeometry | null>(null);
  const rootRef = useRef<HTMLDivElement | null>(null);
  const hoverRef = useRef<CellRef | null>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const settingsMenuRef = useRef<HTMLDivElement>(null);
  const cornerHotRef = useRef(false);
  const hideTimerRef = useRef<number | null>(null);
  const dragActiveRef = useRef(false);
  const resizeStripRef = useRef<ResizeStrip | null>(null);
  const resizeCandidateRef = useRef<{
    table: HTMLTableElement;
    wrapperEl: HTMLElement;
    colIndex: number;
    borderX: number;
  } | null>(null);
  const resizeTimerRef = useRef<number | null>(null);
  const resizeDragRef = useRef<ResizeDrag | null>(null);

  const setGeometry = useCallback((g: TableGeometry | null) => {
    if (g) {
      if (hideTimerRef.current != null) {
        window.clearTimeout(hideTimerRef.current);
        hideTimerRef.current = null;
      }
      geoRef.current = g;
      setGeo(g);
      setChromeVisible(g.source === 'hover');
      return;
    }
    geoRef.current = null;
    setChromeVisible(false);
    // Keep the last geometry mounted briefly so controls can fade out instead of snapping away.
    if (hideTimerRef.current == null) {
      hideTimerRef.current = window.setTimeout(() => {
        hideTimerRef.current = null;
        if (!geoRef.current) setGeo(null);
      }, 170);
    }
  }, []);

  const refresh = useCallback(() => {
    if (!editor.isEditable) {
      setGeometry(null);
      return;
    }
    let g: TableGeometry | null = null;
    if (hoverRef.current) {
      const valid = validCell(hoverRef.current);
      if (valid) {
        hoverRef.current = cellRefFromElement(valid.table.rows[valid.row]?.cells[valid.col] ?? null);
      } else {
        hoverRef.current = null;
      }
      if (hoverRef.current) {
        const hg = geometryFor(hoverRef.current);
        if (hg) g = { ...hg, source: 'hover' };
      }
      if (!g) hoverRef.current = null;
    }
    if (!g) {
      const active = activeCellRef(editor);
      if (active) {
        const ag = geometryFor(active);
        if (ag) g = { ...ag, source: 'caret' };
      }
    }
    setGeometry(g);
    if (resizeStripRef.current) {
      const rs = resizeStripRef.current;
      const wrapperEl = wrapperFor(rs.table);
      if (!wrapperEl || !rs.table.isConnected) {
        resizeStripRef.current = null;
        setResizeStrip(null);
      } else {
        const wRect = wrapperEl.getBoundingClientRect();
        const cell = rs.table.rows[0]?.cells[rs.colIndex];
        if (cell) {
          const next = {
            ...rs,
            left: cell.getBoundingClientRect().right,
            top: wRect.top,
            height: wRect.height,
          };
          resizeStripRef.current = next;
          setResizeStrip(next);
        }
      }
    }
  }, [editor, setGeometry]);

  const setCornerHotState = useCallback((next: boolean) => {
    if (cornerHotRef.current === next) return;
    cornerHotRef.current = next;
    setCornerHot(next);
  }, []);

  const updateCornerHot = useCallback(
    (table: HTMLTableElement, x: number, y: number) => {
      const wrapper = wrapperFor(table);
      if (!wrapper) {
        setCornerHotState(false);
        return;
      }
      const r = wrapper.getBoundingClientRect();
      // Tight top-left-corner zone: the table's first cell, top row handle and six-dot button only.
      const hot = x >= r.left - 48 && x <= r.left + 36 && y >= r.top - 28 && y <= r.top + 34;
      setCornerHotState(hot);
    },
    [setCornerHotState],
  );

  const clearResizeHint = useCallback(() => {
    if (resizeTimerRef.current != null) {
      window.clearTimeout(resizeTimerRef.current);
      resizeTimerRef.current = null;
    }
    resizeCandidateRef.current = null;
    if (resizeStripRef.current) {
      resizeStripRef.current = null;
      setResizeStrip(null);
    }
    if (!resizeDragRef.current) document.body.style.cursor = '';
  }, []);

  const scheduleResizeStrip = useCallback(
    (cand: { table: HTMLTableElement; wrapperEl: HTMLElement; colIndex: number; borderX: number }) => {
      if (resizeDragRef.current) return;
      if (
        resizeStripRef.current &&
        resizeStripRef.current.table === cand.table &&
        resizeStripRef.current.colIndex === cand.colIndex
      ) {
        return;
      }
      const pending = resizeCandidateRef.current;
      if (
        pending &&
        pending.table === cand.table &&
        pending.colIndex === cand.colIndex &&
        resizeTimerRef.current != null
      ) {
        return;
      }
      if (resizeTimerRef.current != null) window.clearTimeout(resizeTimerRef.current);
      if (resizeStripRef.current) {
        resizeStripRef.current = null;
        setResizeStrip(null);
      }
      resizeCandidateRef.current = cand;
      resizeTimerRef.current = window.setTimeout(() => {
        resizeTimerRef.current = null;
        if (resizeCandidateRef.current !== cand) return;
        const wRect = cand.wrapperEl.getBoundingClientRect();
        const strip: ResizeStrip = {
          table: cand.table,
          colIndex: cand.colIndex,
          left: cand.borderX,
          top: wRect.top,
          height: wRect.height,
        };
        resizeStripRef.current = strip;
        setResizeStrip(strip);
        document.body.style.cursor = 'col-resize';
      }, RESIZE_STRIP_DELAY_MS);
    },
    [],
  );

  const beginResize = useCallback(
    (startX: number, tableEl: HTMLTableElement, colIndex: number) => {
      const wrapperEl = wrapperFor(tableEl);
      const firstRow = tableEl.rows[0];
      if (!wrapperEl || !firstRow) return;
      clearResizeHint();
      const colCount = firstRow.cells.length;
      const rawWidths = Array.from(firstRow.cells).map((c) => c.getBoundingClientRect().width);
      const totalRaw = rawWidths.reduce((a, b) => a + b, 0) || 1;
      const availableWidth = Math.max(
        colCount * MIN_COL_WIDTH,
        wrapperEl.clientWidth - 2,
      );
      const scale = availableWidth / totalRaw;
      const initialWidths = rawWidths.map((w) => Math.max(MIN_COL_WIDTH, w * scale));
      const drift = availableWidth - initialWidths.reduce((a, b) => a + b, 0);
      initialWidths[colCount - 1] = Math.max(
        MIN_COL_WIDTH,
        initialWidths[colCount - 1] + drift,
      );

      const cellRect = firstRow.cells[colIndex]?.getBoundingClientRect();
      const wRect = wrapperEl.getBoundingClientRect();
      const strip: ResizeStrip = {
        table: tableEl,
        colIndex,
        left: cellRect?.right ?? wRect.left,
        top: wRect.top,
        height: wRect.height,
      };
      resizeStripRef.current = strip;
      setResizeStrip(strip);
      setResizing(true);
      resizeDragRef.current = {
        table: tableEl,
        colIndex,
        startX,
        initialWidths,
        availableWidth,
      };
      document.body.style.cursor = 'ew-resize';
      document.body.style.userSelect = 'none';
      setDragCursor('resize');

      const onMove = (ev: MouseEvent) => {
        const drag = resizeDragRef.current;
        if (!drag) return;
        const dx = ev.clientX - drag.startX;
        const widths = [...drag.initialWidths];
        if (drag.colIndex < widths.length - 1) {
          const i = drag.colIndex;
          const pair = drag.initialWidths[i] + drag.initialWidths[i + 1];
          const newLeft = clamp(
            drag.initialWidths[i] + dx,
            MIN_COL_WIDTH,
            pair - MIN_COL_WIDTH,
          );
          widths[i] = newLeft;
          widths[i + 1] = pair - newLeft;
        } else {
          const i = drag.colIndex;
          const before = drag.initialWidths
            .slice(0, i)
            .reduce((a, b) => a + b, 0);
          const maxWidth = Math.max(MIN_COL_WIDTH, drag.availableWidth - before);
          widths[i] = clamp(drag.initialWidths[i] + dx, MIN_COL_WIDTH, maxWidth);
        }
        applyColumnWidths(editor, drag.table, widths);
        const liveCell = drag.table.rows[0]?.cells[drag.colIndex];
        if (liveCell) {
          const liveRect = liveCell.getBoundingClientRect();
          const wrapperNow = wrapperFor(drag.table)?.getBoundingClientRect();
          if (wrapperNow) {
            const next: ResizeStrip = {
              ...strip,
              left: liveRect.right,
              top: wrapperNow.top,
              height: wrapperNow.height,
            };
            resizeStripRef.current = next;
            setResizeStrip(next);
          }
        }
        refresh();
      };

      const onUp = () => {
        window.removeEventListener('mousemove', onMove);
        window.removeEventListener('mouseup', onUp);
        resizeDragRef.current = null;
        setResizing(false);
        document.body.style.cursor = '';
        document.body.style.userSelect = '';
        setDragCursor(null);
        clearResizeHint();
        requestAnimationFrame(refresh);
      };

      window.addEventListener('mousemove', onMove);
      window.addEventListener('mouseup', onUp);
    },
    [clearResizeHint, editor, refresh],
  );

  const updateTableFades = useCallback(() => {
    const dom = editor.view.dom as HTMLElement;
    const wrappers = dom.querySelectorAll<HTMLElement>('.tableWrapper');
    wrappers.forEach((w) => {
      w.classList.add('horizontal-scroll-fade');
      const left = w.scrollLeft > 2;
      const right = w.scrollLeft + w.clientWidth < w.scrollWidth - 2;
      w.setAttribute('data-fade-left', left ? 'true' : 'false');
      w.setAttribute('data-fade-right', right ? 'true' : 'false');
    });
  }, [editor]);

  useEffect(() => {
    const dom = editor.view.dom as HTMLElement;
    // The closest note scroller: halo hover (blank space around a table inside the note) is only
    // valid while the pointer is inside this editor's own scroller. A split divider or another
    // pane sits outside it and must never trigger the edge column's hover chrome.
    const scroller = (dom.closest('#note-editor-container') as HTMLElement | null) ?? dom.parentElement;
    let raf = 0;
    const scheduleFades = () => {
      if (raf) return;
      raf = requestAnimationFrame(() => {
        raf = 0;
        updateTableFades();
      });
    };

    const onMove = (e: MouseEvent) => {
      if (resizeDragRef.current || dragActiveRef.current) return;
      const target = e.target as Element | null;
      if (!target) return;
      // A split-pane / sidebar / right-panel divider is being dragged (those add this class).
      // Layout updates lag the pointer by a frame, so mousemove can transiently hit the edge cell;
      // never let that start hover chrome during a pane drag.
      if (document.documentElement.classList.contains('flowr-pane-resizing')) {
        clearResizeHint();
        setCornerHotState(false);
        if (hoverRef.current) {
          hoverRef.current = null;
          refresh();
        }
        return;
      }
      if (target.closest?.('[data-flowr-resize-strip]')) {
        document.body.style.cursor = 'col-resize';
        return;
      }
      if (target.closest?.('[data-flowr-table-chrome]')) {
        clearResizeHint();
        return;
      }
      if (target instanceof Node && dom.contains(target)) {
        const ref = cellRefFromElement(target);
        if (ref && dom.contains(ref.table)) {
          updateCornerHot(ref.table, e.clientX, e.clientY);
          const prev = hoverRef.current;
          if (!prev || prev.table !== ref.table || prev.row !== ref.row || prev.col !== ref.col) {
            hoverRef.current = ref;
            refresh();
          }
          const border = detectColumnBorder(e, ref.table);
          if (border) scheduleResizeStrip(border);
          else clearResizeHint();
          return;
        }
      }
      // Outside this note's scroller (split divider, sidebar resizer, other pane): drop hover
      // instead of treating the pointer as being in the table's halo.
      if (scroller && target instanceof Node && !scroller.contains(target)) {
        clearResizeHint();
        setCornerHotState(false);
        if (hoverRef.current) {
          hoverRef.current = null;
          refresh();
        }
        return;
      }
      // Pointer in the halo around a table (handles / + buttons) wakes the chrome even
      // before the user has hovered a cell directly.
      const near = nearestCellRefNear(dom, e.clientX, e.clientY);
      if (near) {
        updateCornerHot(near.table, e.clientX, e.clientY);
        const prev = hoverRef.current;
        if (!prev || prev.table !== near.table || prev.row !== near.row || prev.col !== near.col) {
          hoverRef.current = near;
          refresh();
        }
        clearResizeHint();
        return;
      }
      if (geoRef.current && isNearChrome(e.clientX, e.clientY, geoRef.current)) {
        updateCornerHot(geoRef.current.cell.table, e.clientX, e.clientY);
        clearResizeHint();
        return;
      }
      clearResizeHint();
      setCornerHotState(false);
      if (hoverRef.current) {
        hoverRef.current = null;
        refresh();
      }
    };

    const onDown = (e: MouseEvent) => {
      if (e.button !== 0 || resizeDragRef.current || dragActiveRef.current) return;
      const target = e.target as Element | null;
      if (!target) return;
      if (target.closest?.('[data-flowr-resize-strip]')) return;
      if (target.closest?.('[data-flowr-table-chrome]')) return;
      if (!(target instanceof Node && dom.contains(target))) return;
      const ref = cellRefFromElement(target);
      if (!ref || !dom.contains(ref.table)) return;
      const border = detectColumnBorder(e, ref.table);
      if (!border) return;
      e.preventDefault();
      e.stopPropagation();
      beginResize(e.clientX, border.table, border.colIndex);
    };

    let scrollIdleTimer: number | null = null;
    const hideWhileScrolling = (e?: Event) => {
      const target = e?.target instanceof Element ? e.target : null;
      if (target && target !== document.documentElement) {
        const related = target.id === 'note-editor-container' || target.contains(dom) || dom.contains(target);
        if (!related) return;
      }
      const root = rootRef.current;
      if (root) {
        root.style.transition = 'none';
        root.style.opacity = '0';
        root.style.visibility = 'hidden';
      }
      if (scrollIdleTimer != null) window.clearTimeout(scrollIdleTimer);
      scrollIdleTimer = window.setTimeout(() => {
        scrollIdleTimer = null;
        refresh();
        updateTableFades();
        const r = rootRef.current;
        if (r) {
          r.style.transition = '';
          r.style.opacity = '';
          r.style.visibility = '';
        }
      }, 140);
    };
    const onEditorChange = () => {
      refresh();
      updateTableFades();
    };
    const observer = new MutationObserver(scheduleFades);
    observer.observe(dom, { childList: true, subtree: true });
    // Table wrappers move when the window / split pane changes width: keep hover highlight,
    // handles and resize strip aligned with the live cell rects.
    const resizeObserver =
      typeof ResizeObserver !== 'undefined'
        ? new ResizeObserver(() => {
            if (resizeDragRef.current || dragActiveRef.current) return;
            refresh();
            updateTableFades();
          })
        : null;
    resizeObserver?.observe(dom);
    if (dom.parentElement) resizeObserver?.observe(dom.parentElement);
    // Also observe the note scroller and its ancestors: in split view the note content is centered
    // (max-w-[800px]), so resizing the pane can move the table without changing the editor's own
    // width. Without observing an element whose width changes (scroller / column), ResizeObserver
    // would never fire and fixed-position chrome would stay at the old coordinates.
    if (resizeObserver) {
      let anc: HTMLElement | null = dom.parentElement;
      for (let depth = 0; anc && depth < 8; depth += 1) {
        resizeObserver.observe(anc);
        anc = anc.parentElement;
      }
    }
    document.addEventListener('mousemove', onMove);
    document.addEventListener('mousedown', onDown, true);
    document.addEventListener('scroll', hideWhileScrolling, true);
    window.addEventListener('resize', hideWhileScrolling);
    editor.on('transaction', onEditorChange);
    editor.on('selectionUpdate', onEditorChange);
    refresh();
    updateTableFades();
    return () => {
      observer.disconnect();
      resizeObserver?.disconnect();
      if (raf) cancelAnimationFrame(raf);
      if (scrollIdleTimer != null) window.clearTimeout(scrollIdleTimer);
      document.removeEventListener('mousemove', onMove);
      document.removeEventListener('mousedown', onDown, true);
      document.removeEventListener('scroll', hideWhileScrolling, true);
      window.removeEventListener('resize', hideWhileScrolling);
      editor.off('transaction', onEditorChange);
      editor.off('selectionUpdate', onEditorChange);
      if (resizeTimerRef.current != null) window.clearTimeout(resizeTimerRef.current);
      if (hideTimerRef.current != null) {
        window.clearTimeout(hideTimerRef.current);
        hideTimerRef.current = null;
      }
      document.body.style.cursor = '';
      document.body.style.userSelect = '';
      setDragCursor(null);
    };
  }, [beginResize, clearResizeHint, editor, refresh, scheduleResizeStrip, setCornerHotState, updateCornerHot, updateTableFades]);

  useEffect(() => {
    if (!settingsMenu) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setSettingsMenu(null);
    };
    document.addEventListener('keydown', onKey, true);
    return () => document.removeEventListener('keydown', onKey, true);
  }, [settingsMenu]);

  useEffect(() => {
    if (!menu) return;
    const onDown = (e: MouseEvent) => {
      if (menuRef.current && menuRef.current.contains(e.target as Node)) return;
      setMenu(null);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMenu(null);
    };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey, true);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey, true);
    };
  }, [menu]);

  const openMenu = useCallback(
    (kind: HandleKind, index: number, table: HTMLTableElement, rect: DOMRect) => {
      const rows = table.rows.length;
      const cols = table.rows[clamp(index, 0, rows - 1)]?.cells.length ?? 1;
      const { canUp, canDown } = tableBlockBounds(editor, table);
      const width = 226;
      // Header (~22px) + 5 items × 30px + divider (~9px) + delete item 30px + gaps/padding.
      const height = 246;
      const x = clamp(rect.left + rect.width / 2 - width / 2, 8, Math.max(8, window.innerWidth - width - 8));
      let y = rect.bottom + 8;
      let up = false;
      if (y + height > window.innerHeight - 8) { y = Math.max(8, rect.top - height - 8); up = true; }
      setMenu({ kind, index, table, x, y, rowCount: rows, colCount: cols, canUp, canDown, up });
      clearResizeHint();
    },
    [clearResizeHint, editor],
  );

  const beginHandle = useCallback(
    (e: React.MouseEvent<HTMLButtonElement>, kind: HandleKind, index: number, table: HTMLTableElement) => {
      if (e.button !== 0) return;
      e.preventDefault();
      e.stopPropagation();
      clearResizeHint();
      const rect = e.currentTarget.getBoundingClientRect();
      const startX = e.clientX;
      const startY = e.clientY;
      let active = false;
      let target = index;
      let place: 'before' | 'after' = 'after';
      let lastX = startX;
      let lastY = startY;
      let moved = false;

      const onMove = (ev: MouseEvent) => {
        if (!moved && Math.hypot(ev.clientX - startX, ev.clientY - startY) < 4) return;
        if (!moved) {
          moved = true;
          active = true;
          dragActiveRef.current = true;
          setMenu(null);
          setDragging({ kind, from: index, target: index, place, x: ev.clientX, y: ev.clientY });
          document.body.style.cursor = kind === 'row' ? 'grabbing' : 'ew-resize';
          document.body.style.userSelect = 'none';
          setDragCursor(kind);
        }
        lastX = ev.clientX;
        lastY = ev.clientY;
        // Track the pointer even outside the table (clamped to the first/last slot).
        const drop = computeDropTarget(ev, table, kind);
        if (drop) {
          target = drop.target;
          place = drop.place;
        }
        setDragging({ kind, from: index, target, place, x: lastX, y: lastY });
      };

      const onUp = () => {
        window.removeEventListener('mousemove', onMove);
        window.removeEventListener('mouseup', onUp);
        dragActiveRef.current = false;
        document.body.style.cursor = '';
        document.body.style.userSelect = '';
        setDragCursor(null);
        setDragging(null);
        if (active) {
          // Insertion boundary (before/after the hovered row/column) mapped to the final index
          // after removing the dragged item from the list.
          const boundary = target + (place === 'after' ? 1 : 0);
          const to = boundary <= index ? boundary : boundary - 1;
          if (to !== index) {
            hoverRef.current = null;
            reorderTable(editor, table, kind, index, to);
          }
          requestAnimationFrame(refresh);
        } else {
          openMenu(kind, index, table, rect);
        }
      };

      window.addEventListener('mousemove', onMove);
      window.addEventListener('mouseup', onUp);
    },
    [clearResizeHint, editor, openMenu, refresh],
  );

  const runMenuAction = useCallback(
    (id: string) => {
      if (!menu) return;
      const { kind, index, table } = menu;
      const selectRow = kind === 'row' ? index : 0;
      const selectCol = kind === 'col' ? index : 0;
      setMenu(null);
      if (id === 'table-up') {
        moveTableBlock(editor, table, 'up');
        hoverRef.current = null;
        requestAnimationFrame(refresh);
        return;
      }
      if (id === 'table-down') {
        moveTableBlock(editor, table, 'down');
        hoverRef.current = null;
        requestAnimationFrame(refresh);
        return;
      }
      selectTableCell(editor, table, selectRow, selectCol);
      const chain = editor.chain().focus();
      if (id === 'row-above') chain.addRowBefore().run();
      else if (id === 'row-below') chain.addRowAfter().run();
      else if (id === 'delete-row') chain.deleteRow().run();
      else if (id === 'col-left') chain.addColumnBefore().run();
      else if (id === 'col-right') chain.addColumnAfter().run();
      else if (id === 'delete-col') chain.deleteColumn().run();
      else if (id === 'row-up') {
        hoverRef.current = null;
        reorderTable(editor, table, 'row', index, Math.max(0, index - 1));
      } else if (id === 'row-down') {
        hoverRef.current = null;
        reorderTable(editor, table, 'row', index, Math.min(menu.rowCount - 1, index + 1));
      } else if (id === 'col-up') {
        hoverRef.current = null;
        reorderTable(editor, table, 'col', index, Math.max(0, index - 1));
      } else if (id === 'col-down') {
        hoverRef.current = null;
        reorderTable(editor, table, 'col', index, Math.min(menu.colCount - 1, index + 1));
      }
      requestAnimationFrame(refresh);
    },
    [editor, menu, refresh],
  );

  const addColumnAfterLast = useCallback(() => {
    if (!geo) return;
    const { cell, rowCount, colCount } = geo;
    selectTableCell(editor, cell.table, 0, colCount - 1);
    editor.chain().focus().addColumnAfter().run();
    requestAnimationFrame(() => {
      selectTableCell(editor, cell.table, Math.min(1, rowCount - 1), colCount);
      refresh();
    });
  }, [editor, geo, refresh]);

  const addRowAfterLast = useCallback(() => {
    if (!geo) return;
    const { cell, rowCount } = geo;
    selectTableCell(editor, cell.table, rowCount - 1, 0);
    editor.chain().focus().addRowAfter().run();
    requestAnimationFrame(() => {
      selectTableCell(editor, cell.table, rowCount, 0);
      refresh();
    });
  }, [editor, geo, refresh]);

  const applyTableSetting = useCallback(
    (table: HTMLTableElement, patch: { textAlign?: string | null; tableBorder?: string | null }) => {
      const info = tableInfo(editor, table);
      if (!info) return;
      const hover = hoverRef.current;
      const tr = editor.state.tr.setNodeMarkup(info.pos, undefined, {
        ...info.node.attrs,
        ...patch,
      });
      editor.view.dispatch(tr);
      const rebind = () => {
        // setNodeMarkup replaces the table DOM node; rebind hover + open settings to the new one.
        const nextTable = editor.view.dom.querySelectorAll('table')[info.index] as
          | HTMLTableElement
          | undefined;
        if (nextTable) {
          hoverRef.current = {
            table: nextTable,
            row: clamp(hover?.row ?? 0, 0, nextTable.rows.length - 1),
            col: clamp(hover?.col ?? 0, 0, (nextTable.rows[0]?.cells.length ?? 1) - 1),
          };
          setSettingsMenu((prev) => (prev ? { ...prev, table: nextTable } : prev));
        }
        refresh();
        updateTableFades();
      };
      window.setTimeout(rebind, 0);
    },
    [editor, refresh, updateTableFades],
  );

  const openTableSettings = useCallback(
    (table: HTMLTableElement, button: DOMRect) => {
      clearResizeHint();
      setSettingsMenu((prev) => {
        if (prev && prev.table === table) return null;
        const width = 196;
        const height = 224;
        const x = clamp(button.left, 8, Math.max(8, window.innerWidth - width - 8));
        let y = button.bottom + 6;
        let up = false;
        if (y + height > window.innerHeight - 8) { y = Math.max(8, button.top - height - 6); up = true; }
        return { table, x, y, sub: null, up };
      });
    },
    [clearResizeHint],
  );

  const beginTableSettingsHandle = useCallback(
    (e: React.MouseEvent<HTMLButtonElement>, table: HTMLTableElement) => {
      if (e.button !== 0) return;
      e.preventDefault();
      e.stopPropagation();
      clearResizeHint();
      const rect = e.currentTarget.getBoundingClientRect();
      const startX = e.clientX;
      const startY = e.clientY;
      let moved = false;
      let lastSlot: number | null = null;

      const onMove = (ev: MouseEvent) => {
        if (!moved && Math.hypot(ev.clientX - startX, ev.clientY - startY) < 4) return;
        if (!moved) {
          moved = true;
          setMenu(null);
          setSettingsMenu(null);
          setCornerHotState(false);
          dragActiveRef.current = true;
          document.body.style.cursor = 'grabbing';
          document.body.style.userSelect = 'none';
        }
        const info = tableInfo(editor, table);
        if (!info) return;
        const doc = editor.state.doc;
        const remaining: Array<{ rect: DOMRect | null }> = [];
        doc.forEach((_node, offset) => {
          if (offset === info.pos) return;
          const dom = editor.view.nodeDOM(offset);
          const el = dom instanceof HTMLElement ? dom : null;
          remaining.push({ rect: el ? el.getBoundingClientRect() : null });
        });
        const edRect = editor.view.dom.getBoundingClientRect();
        let slot = remaining.length;
        let lineY = edRect.top;
        let any = false;
        for (let k = 0; k < remaining.length; k++) {
          const r = remaining[k].rect;
          if (!r) continue;
          any = true;
          if (ev.clientY < r.top + r.height / 2) {
            slot = k;
            lineY = r.top;
            break;
          }
          lineY = r.bottom;
        }
        if (!any) lineY = edRect.top;
        lastSlot = slot;
        const wEl = wrapperFor(table);
        const wRect = wEl?.getBoundingClientRect() ?? null;
        setTableDrag({
          lineY,
          left: edRect.left,
          width: edRect.width,
          dim: wRect
            ? { left: wRect.left, top: wRect.top, width: wRect.width, height: wRect.height }
            : null,
        });
      };

      const onUp = () => {
        window.removeEventListener('mousemove', onMove);
        window.removeEventListener('mouseup', onUp);
        dragActiveRef.current = false;
        document.body.style.cursor = '';
        document.body.style.userSelect = '';
        setTableDrag(null);
        if (!moved) {
          openTableSettings(table, rect);
          return;
        }
        const slot = lastSlot;
        if (slot == null) {
          requestAnimationFrame(refresh);
          return;
        }
        const info = tableInfo(editor, table);
        if (!info) {
          requestAnimationFrame(refresh);
          return;
        }
        const doc = editor.state.doc;
        const all: ProseMirrorNode[] = [];
        doc.forEach((node) => all.push(node));
        const sourceIndex = info.blockIndex;
        const remaining = all.filter((_node, i) => i !== sourceIndex);
        const target = clamp(slot, 0, remaining.length);
        if (target === sourceIndex) {
          requestAnimationFrame(refresh);
          return;
        }
        const children = [...remaining];
        children.splice(target, 0, info.node);
        const newDoc = doc.type.create(doc.attrs, children);
        const tr = editor.state.tr.replaceWith(0, doc.content.size, newDoc);
        editor.view.dispatch(tr);
        hoverRef.current = null;
        setSettingsMenu(null);
        setCornerHotState(false);
        requestAnimationFrame(() => {
          refresh();
          updateTableFades();
        });
      };

      window.addEventListener('mousemove', onMove);
      window.addEventListener('mouseup', onUp);
    },
    [clearResizeHint, editor, openTableSettings, refresh, setCornerHotState, updateTableFades],
  );

  if (!geo) return null;

  const {
    wrapperRect,
    rowRect,
    colRect,
    cellRect,
    cell,
    clippedColLeft,
    clippedColWidth,
  } = geo;
  const visible =
    wrapperRect.bottom > 0 &&
    wrapperRect.top < window.innerHeight &&
    wrapperRect.right > 0 &&
    wrapperRect.left < window.innerWidth;
  if (!visible) return null;

  const tableEl = cell.table;
  const focusedMenu = menu && menu.table === tableEl ? menu : null;
  const isDragging = !!dragging;
  const showHover = geo.source === 'hover' && !isDragging && !focusedMenu;
  const showCaret = geo.source === 'caret' && !isDragging && !focusedMenu;

  const rowHighlightHeight = Math.min(
    Math.max(rowRect.height, 0),
    Math.max(0, wrapperRect.bottom - Math.max(rowRect.top, wrapperRect.top)),
  );
  const rowHighlightTop = Math.max(rowRect.top, wrapperRect.top);

  const focusedRect = (() => {
    if (!focusedMenu) return null;
    const el =
      focusedMenu.kind === 'row'
        ? tableEl.rows[focusedMenu.index]
        : tableEl.rows[0]?.cells[focusedMenu.index];
    if (!el) return null;
    const r = el.getBoundingClientRect();
    if (focusedMenu.kind === 'row') {
      const top = Math.max(r.top, wrapperRect.top + 1);
      const bottom = Math.min(r.bottom, wrapperRect.bottom - 1);
      return {
        left: wrapperRect.left + 1,
        top,
        width: Math.max(0, wrapperRect.width - 2),
        height: Math.max(0, bottom - top),
      };
    }
    const left = Math.max(r.left, wrapperRect.left + 1);
    const right = Math.min(r.right, wrapperRect.right - 1);
    return {
      left,
      top: wrapperRect.top + 1,
      width: Math.max(0, right - left),
      height: Math.max(0, wrapperRect.height - 2),
    };
  })();

  const dragDim = (() => {
    if (!dragging) return null;
    if (dragging.kind === 'row') {
      const r = tableEl.rows[dragging.from]?.getBoundingClientRect();
      if (!r) return null;
      const top = Math.max(r.top, wrapperRect.top + 1);
      const bottom = Math.min(r.bottom, wrapperRect.bottom - 1);
      return {
        left: wrapperRect.left + 1,
        top,
        width: Math.max(0, wrapperRect.width - 2),
        height: Math.max(0, bottom - top),
      };
    }
    const r = tableEl.rows[0]?.cells[dragging.from]?.getBoundingClientRect();
    if (!r) return null;
    const left = Math.max(r.left, wrapperRect.left + 1);
    const right = Math.min(r.right, wrapperRect.right - 1);
    return {
      left,
      top: wrapperRect.top + 1,
      width: Math.max(0, right - left),
      height: Math.max(0, wrapperRect.height - 2),
    };
  })();

  const colHandleLeft = clamp(
    Math.min(Math.max(colRect.left + colRect.width / 2, wrapperRect.left + 20), wrapperRect.right - 20) -
      18,
    4,
    window.innerWidth - 40,
  );
  // Center each handle on the table edge so the table border passes under its middle.
  const colHandleTop = Math.max(2, wrapperRect.top - 14);
  const rowHandleLeft = Math.max(2, wrapperRect.left - 14);
  const rowHandleTop = clamp(
    rowRect.top + rowRect.height / 2 - 16,
    2,
    window.innerHeight - 34,
  );

  const dragLine = (() => {
    if (!dragging) return null;
    if (dragging.kind === 'row') {
      const rowEl = tableEl.rows[dragging.target];
      if (!rowEl) return null;
      const r = rowEl.getBoundingClientRect();
      const top = clamp(
        (dragging.place === 'after' ? r.bottom : r.top) - 1,
        wrapperRect.top,
        Math.max(wrapperRect.top, wrapperRect.bottom - 2),
      );
      return {
        horizontal: true,
        left: wrapperRect.left + 1,
        top,
        width: Math.max(0, wrapperRect.width - 2),
        height: 2,
      };
    }
    const cellEl = tableEl.rows[0]?.cells[dragging.target];
    if (!cellEl) return null;
    const r = cellEl.getBoundingClientRect();
    const left = clamp(
      (dragging.place === 'after' ? r.right : r.left) - 1,
      wrapperRect.left,
      Math.max(wrapperRect.left, wrapperRect.right - 2),
    );
    return {
      horizontal: false,
      left,
      top: wrapperRect.top + 1,
      width: 2,
      height: Math.max(0, wrapperRect.height - 2),
    };
  })();

  const addColLeft = Math.min(wrapperRect.right + 4, window.innerWidth - 30);
  const addColTop = clamp(wrapperRect.top + 5, 4, window.innerHeight - 30);
  const addRowLeft = Math.max(4, wrapperRect.left);
  const addRowTop = Math.min(wrapperRect.bottom + 5, window.innerHeight - 30);

  // Whole-table settings handle: sits a few px left of the top-left row drag handle.
  const topRowRect = tableEl.rows[0]?.getBoundingClientRect() ?? wrapperRect;
  const topRowHandleTop = clamp(topRowRect.top + topRowRect.height / 2 - 16, 2, window.innerHeight - 34);
  const settingsButtonLeft = Math.max(2, rowHandleLeft - 20);
  const settingsButtonTop = topRowHandleTop + 2;
  const settingsOpenForTable = settingsMenu?.table === tableEl;
  const showSettingsButton = (cornerHot || settingsOpenForTable) && !isDragging;

  const settingsTable = settingsMenu?.table ?? null;
  const settingsWrapper = settingsTable ? wrapperFor(settingsTable) : null;
  const settingsRect = settingsWrapper?.getBoundingClientRect() ?? null;
  const settingsCan = settingsTable
    ? tableBlockBounds(editor, settingsTable)
    : { canUp: false, canDown: false };
  const settingsAlign = settingsTable
    ? (settingsTable.getAttribute('data-align') || 'left').toLowerCase()
    : 'left';
  const settingsBorder = settingsTable
    ? settingsTable.getAttribute('data-table-border') || 'grid'
    : 'grid';
  const colHandleActive = !!menu && menu.table === tableEl && menu.kind === 'col' && menu.index === cell.col;
  const rowHandleActive = !!menu && menu.table === tableEl && menu.kind === 'row' && menu.index === cell.row;
  const activeHandleStyle = {
    borderColor: 'rgba(77,163,255,0.55)',
    backgroundColor: 'color-mix(in srgb, #4DA3FF 20%, var(--app-background))',
    color: '#4DA3FF',
  } as const;

  return createPortal(
    <div
      data-flowr-table-chrome
      ref={rootRef}
      className="pointer-events-none fixed inset-0 z-[80]"
    >
      {/* Very light hover wash: neutral, no outlines. */}
      {showHover && clippedColWidth > 0 ? (
        <div
          className="pointer-events-none fixed transition-colors duration-100"
          style={{
            left: clippedColLeft,
            top: wrapperRect.top + 1,
            width: clippedColWidth,
            height: Math.max(0, wrapperRect.height - 2),
            background: 'rgba(255,255,255,0.022)',
          }}
        />
      ) : null}
      {showHover ? (
        <div
          className="pointer-events-none fixed transition-colors duration-100"
          style={{
            left: wrapperRect.left + 1,
            top: rowHighlightTop,
            width: Math.max(0, wrapperRect.width - 2),
            height: rowHighlightHeight,
            background: 'rgba(255,255,255,0.016)',
          }}
        />
      ) : null}
      {showHover && cellRect.right > wrapperRect.left && cellRect.left < wrapperRect.right ? (
        <div
          className="pointer-events-none fixed"
          style={{
            left: Math.max(cellRect.left, wrapperRect.left + 1),
            top: cellRect.top,
            width:
              Math.min(cellRect.right, wrapperRect.right - 1) -
              Math.max(cellRect.left, wrapperRect.left + 1),
            height: cellRect.height,
            background: 'rgba(255,255,255,0.025)',
          }}
        />
      ) : null}

      {/* Caret in a cell: just a soft mono wash, no border. */}
      {showCaret && cellRect.right > wrapperRect.left && cellRect.left < wrapperRect.right ? (
        <div
          className="pointer-events-none fixed"
          style={{
            left: Math.max(cellRect.left, wrapperRect.left + 1),
            top: cellRect.top,
            width:
              Math.min(cellRect.right, wrapperRect.right - 1) -
              Math.max(cellRect.left, wrapperRect.left + 1),
            height: cellRect.height,
            background: 'rgba(255,255,255,0.035)',
          }}
        />
      ) : null}

      {/* Focused row/column (menu open): soft blue fill + 1px blue stroke only here. */}
      {focusedRect ? (
        <div
          className="pointer-events-none fixed"
          style={{
            left: focusedRect.left,
            top: focusedRect.top,
            width: focusedRect.width,
            height: focusedRect.height,
            background: 'rgba(77,163,255,0.075)',
            boxShadow: 'inset 0 0 0 1px rgba(77,163,255,0.55)',
          }}
        />
      ) : null}

      {/* Dragged row/column: fade its contents toward the page background (like lower opacity). */}
      {dragDim ? (
        <div
          className="pointer-events-none fixed"
          style={{
            left: dragDim.left,
            top: dragDim.top,
            width: dragDim.width,
            height: dragDim.height,
            background: 'var(--app-background)',
            opacity: 0.66,
          }}
        />
      ) : null}

      {/* Whole-table selection highlight while the table settings menu is open: same
          blue wash + 1px stroke as a focused row/column, applied to the whole table. */}
      {settingsRect ? (
        <div
          data-flowr-table-settings-border
          className="pointer-events-none fixed"
          style={{
            left: settingsRect.left + 1,
            top: settingsRect.top + 1,
            width: Math.max(0, settingsRect.width - 2),
            height: Math.max(0, settingsRect.height - 2),
            background: 'rgba(77,163,255,0.075)',
            boxShadow: 'inset 0 0 0 1px rgba(77,163,255,0.55)',
          }}
        />
      ) : null}

      {/* Whole-table drag: dim the table + horizontal insertion line. */}
      {tableDrag ? (
        <>
          {tableDrag.dim ? (
            <div
              className="pointer-events-none fixed"
              style={{
                left: tableDrag.dim.left,
                top: tableDrag.dim.top,
                width: tableDrag.dim.width,
                height: tableDrag.dim.height,
                background: 'var(--app-background)',
                opacity: 0.66,
              }}
            />
          ) : null}
          <div
            data-flowr-table-drop-line
            className="pointer-events-none fixed z-[140] rounded-full bg-[#4DA3FF]"
            style={{
              left: tableDrag.left,
              top: tableDrag.lineY - 1,
              width: tableDrag.width,
              height: 2,
            }}
          />
        </>
      ) : null}

      {/* Controls fade in/out as a group; highlights and the caret wash live outside. */}
      <div
        data-flowr-table-controls
        className="pointer-events-none fixed inset-0 transition-opacity duration-150 ease-out"
        style={{ opacity: chromeVisible ? 1 : 0 }}
        aria-hidden={!chromeVisible}
      >
      {/* Solid column resize strip (single, spans the whole table height); neutral until dragged. */}
      {resizeStrip ? (
        <div
          data-flowr-resize-strip
          className="group/strip fixed z-[90] cursor-col-resize"
          style={{
            left: resizeStrip.left - 5,
            top: resizeStrip.top,
            width: 10,
            height: resizeStrip.height,
            pointerEvents: chromeVisible ? 'auto' : 'none',
          }}
          onMouseDown={(e) => {
            e.preventDefault();
            e.stopPropagation();
            beginResize(e.clientX, resizeStrip.table, resizeStrip.colIndex);
          }}
        >
          <div
            className={cn(
              'pointer-events-none mx-auto h-full w-[2px] rounded-full transition-colors duration-150',
              resizing
                ? 'bg-[#4DA3FF]'
                : 'bg-[var(--bone-30)] group-hover/strip:bg-[var(--bone-60)]',
            )}
          />
        </div>
      ) : null}

      {/* Column handle above the column: compact Claude-style pill in a forgiving hit area. */}
      <div
        className="fixed"
        style={{
          left: colHandleLeft,
          top: colHandleTop,
          pointerEvents: chromeVisible ? 'auto' : 'none',
        }}
      >
        <Tooltip content="Click for column options · drag to move" delay={350} ignoreSuppression>
          <button
            type="button"
            aria-label="Column options"
            onMouseDown={(e) => beginHandle(e, 'col', cell.col, cell.table)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                openMenu('col', cell.col, cell.table, e.currentTarget.getBoundingClientRect());
              }
            }}
            className="group/handle flex h-7 w-9 cursor-grab items-center justify-center bg-transparent"
          >
            <span
              data-active={colHandleActive ? 'true' : undefined}
              className="flex h-4 w-6 items-center justify-center rounded-[6px] border border-[var(--bone-10)] bg-[var(--surface-nested)] text-[var(--bone-60)] transition-colors duration-150 group-hover/handle:border-[var(--bone-15)] group-hover/handle:bg-[var(--surface-nested-hover)] group-hover/handle:text-[var(--bone-70)]"
              style={colHandleActive ? activeHandleStyle : undefined}
            >
              <HandleGlyph orientation="column" />
            </span>
          </button>
        </Tooltip>
      </div>

      {/* Whole-table settings button: 6 dots, sits left of the top-left row handle. Always
          mounted inside the controls group so it fades in/out like the row/column handles. */}
      <div
        className="fixed transition-opacity duration-150 ease-out"
        style={{
          left: settingsButtonLeft,
          top: settingsButtonTop,
          opacity: showSettingsButton ? 1 : 0,
          pointerEvents: showSettingsButton && chromeVisible ? 'auto' : 'none',
        }}
        aria-hidden={!showSettingsButton}
      >
          <Tooltip content="Click for table settings · drag to move" delay={350} ignoreSuppression>
            <button
              type="button"
              aria-label="Table settings"
              aria-haspopup="menu"
              aria-expanded={settingsOpenForTable}
              onMouseDown={(e) => beginTableSettingsHandle(e, tableEl)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  openTableSettings(tableEl, e.currentTarget.getBoundingClientRect());
                }
              }}
              className={cn(
                'flex h-7 w-5 items-center justify-center rounded-[6px] transition-colors duration-150',
                settingsOpenForTable
                  ? ''
                  : 'bg-[var(--surface-nested)] text-[var(--bone-30)] hover:bg-[var(--surface-nested-hover)] hover:text-[var(--bone-90)]',
              )}
              style={
                settingsOpenForTable
                  ? {
                      background: 'color-mix(in srgb, #4DA3FF 20%, var(--app-background))',
                      color: '#4DA3FF',
                    }
                  : undefined
              }
            >
              <span className="grid grid-cols-2 gap-x-[3px] gap-y-[2px]" aria-hidden>
                {Array.from({ length: 6 }).map((_, i) => (
                  <span key={i} className="h-[3px] w-[3px] rounded-full bg-current" />
                ))}
              </span>
            </button>
          </Tooltip>
        </div>

      {/* Row handle left of the row */}
      <div
        className="fixed"
        style={{
          left: rowHandleLeft,
          top: rowHandleTop,
          pointerEvents: chromeVisible ? 'auto' : 'none',
        }}
      >
        <Tooltip content="Click for row options · drag to move" delay={350} ignoreSuppression>
          <button
            type="button"
            aria-label="Row options"
            onMouseDown={(e) => beginHandle(e, 'row', cell.row, cell.table)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                openMenu('row', cell.row, cell.table, e.currentTarget.getBoundingClientRect());
              }
            }}
            className="group/handle flex h-8 w-7 cursor-grab items-center justify-center bg-transparent"
          >
            <span
              data-active={rowHandleActive ? 'true' : undefined}
              className="flex h-6 w-4 items-center justify-center rounded-[6px] border border-[var(--bone-10)] bg-[var(--surface-nested)] text-[var(--bone-60)] transition-colors duration-150 group-hover/handle:border-[var(--bone-15)] group-hover/handle:bg-[var(--surface-nested-hover)] group-hover/handle:text-[var(--bone-70)]"
              style={rowHandleActive ? activeHandleStyle : undefined}
            >
              <HandleGlyph orientation="row" />
            </span>
          </button>
        </Tooltip>
      </div>

      {/* Row / column insertion line while dragging — the only drop indicator, no end dots. */}
      {dragLine ? (
        <div
          data-flowr-table-drop-line
          className="pointer-events-none fixed z-[140] rounded-full bg-[#4DA3FF] shadow-[0_0_0_1px_rgba(10,10,10,0.2)]"
          style={{
            left: dragLine.left,
            top: dragLine.top,
            width: dragLine.width,
            height: dragLine.height,
          }}
        />
      ) : null}

      {/* Add column (right edge) */}
      <div
        className="fixed"
        style={{
          left: addColLeft,
          top: addColTop,
          pointerEvents: chromeVisible ? 'auto' : 'none',
        }}
      >
        <Tooltip content="Add column" delay={350} ignoreSuppression>
          <button
            type="button"
            aria-label="Add column"
            onClick={addColumnAfterLast}
            onMouseDown={(e) => e.preventDefault()}
            className="flex h-6 w-6 items-center justify-center rounded-[5px] text-[var(--bone-30)] transition-colors hover:bg-[var(--bone-6)] hover:text-[var(--bone-70)]"
          >
            <Plus className="h-3.5 w-3.5" strokeWidth={2} />
          </button>
        </Tooltip>
      </div>

      {/* Add row (below-left) */}
      <div
        className="fixed"
        style={{
          left: addRowLeft,
          top: addRowTop,
          pointerEvents: chromeVisible ? 'auto' : 'none',
        }}
      >
        <Tooltip content="Add row below table" delay={350} ignoreSuppression>
          <button
            type="button"
            aria-label="Add row"
            onClick={addRowAfterLast}
            onMouseDown={(e) => e.preventDefault()}
            className="flex h-6 w-6 items-center justify-center rounded-[5px] text-[var(--bone-30)] transition-colors hover:bg-[var(--bone-6)] hover:text-[var(--bone-70)]"
          >
            <Plus className="h-3.5 w-3.5" strokeWidth={2} />
          </button>
        </Tooltip>
      </div>

      {menu ? (
        <div className="pointer-events-auto">
          <div
            className="fixed inset-0 z-[110]"
            onMouseDown={(e) => {
              e.preventDefault();
              setMenu(null);
            }}
          />
          <div
            ref={menuRef}
            data-popup-state="open"
            data-popup-motion={menu.up ? 'up' : 'drop'}
            className="flowr-menu fixed z-[130] w-[210px]"
            style={{ left: menu.x, top: menu.y }}
            onMouseDown={(e) => e.stopPropagation()}
          >
            <MenuSection>{menu.kind === 'row' ? 'Row options' : 'Column options'}</MenuSection>
            {menuItemRows(
              menu.kind,
              menu.index,
              menu.rowCount,
              menu.colCount,
            ).map((item) => {
              const Icon = item.icon;
              return (
                <button
                  key={item.id}
                  type="button"
                  disabled={item.disabled}
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => runMenuAction(item.id)}
                  className={cn(
                    'flowr-menu-item',
                    item.danger && 'flowr-menu-item-danger',
                    item.disabled && 'pointer-events-none opacity-35',
                  )}
                >
                  <Icon className="h-3.5 w-3.5" strokeWidth={2} />
                  <span className="flex-1">{item.label}</span>
                </button>
              );
            })}
            <div className="flowr-menu-divider" />
            <button
              type="button"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => {
                selectTableCell(editor, menu.table, 0, 0);
                editor.chain().focus().deleteTable().run();
                setMenu(null);
                hoverRef.current = null;
                requestAnimationFrame(refresh);
              }}
              className="flowr-menu-item-danger"
            >
              <TableIcon className="h-3.5 w-3.5" strokeWidth={2} />
              <span className="flex-1">Delete table</span>
            </button>
          </div>
        </div>
      ) : null}
      </div>

      {/* Table settings menu: alignment + borders + delete. */}
      {settingsMenu
        ? (() => {
            const table = settingsMenu.table;
            return (
              <div className="pointer-events-auto">
                <div
                  className="fixed inset-0 z-[110]"
                  onMouseDown={(e) => {
                    e.preventDefault();
                    setSettingsMenu(null);
                  }}
                />
                <div
                  ref={settingsMenuRef}
                  role="menu"
                  aria-label="Table settings"
                  data-popup-state="open"
                  data-popup-motion={settingsMenu.up ? 'up-left' : 'down-left'}
                  className="flowr-menu fixed z-[130] w-[210px]"
                  style={{ left: settingsMenu.x, top: settingsMenu.y }}
                  onMouseDown={(e) => e.stopPropagation()}
                >
                  <MenuSection>Table settings</MenuSection>
                  <button
                    type="button"
                    role="menuitem"
                    data-settings-row="align"
                    className="flowr-menu-item"
                    onMouseEnter={() => setSettingsMenu((prev) => (prev ? { ...prev, sub: 'align' } : prev))}
                    onClick={() => setSettingsMenu((prev) => (prev ? { ...prev, sub: 'align' } : prev))}
                  >
                    <span className="flex-1">Align table</span>
                    <ChevronRight className="h-3.5 w-3.5 text-[var(--bone-60)]" strokeWidth={2} />
                  </button>
                  <button
                    type="button"
                    role="menuitem"
                    data-settings-row="borders"
                    className="flowr-menu-item"
                    onMouseEnter={() => setSettingsMenu((prev) => (prev ? { ...prev, sub: 'borders' } : prev))}
                    onClick={() => setSettingsMenu((prev) => (prev ? { ...prev, sub: 'borders' } : prev))}
                  >
                    <span className="flex-1">Borders</span>
                    <ChevronRight className="h-3.5 w-3.5 text-[var(--bone-60)]" strokeWidth={2} />
                  </button>
                  <button
                    type="button"
                    role="menuitem"
                    disabled={!settingsCan.canUp}
                    className={cn(
                      'flowr-menu-item',
                      !settingsCan.canUp && 'pointer-events-none opacity-35',
                    )}
                    onMouseEnter={() => setSettingsMenu((prev) => (prev ? { ...prev, sub: null } : prev))}
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => {
                      moveTableBlock(editor, table, 'up');
                      setSettingsMenu(null);
                      hoverRef.current = null;
                      setCornerHotState(false);
                      requestAnimationFrame(refresh);
                    }}
                  >
                    <ArrowUp className="h-3.5 w-3.5" strokeWidth={2} />
                    <span className="flex-1">Move table up</span>
                  </button>
                  <button
                    type="button"
                    role="menuitem"
                    disabled={!settingsCan.canDown}
                    className={cn(
                      'flowr-menu-item',
                      !settingsCan.canDown && 'pointer-events-none opacity-35',
                    )}
                    onMouseEnter={() => setSettingsMenu((prev) => (prev ? { ...prev, sub: null } : prev))}
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => {
                      moveTableBlock(editor, table, 'down');
                      setSettingsMenu(null);
                      hoverRef.current = null;
                      setCornerHotState(false);
                      requestAnimationFrame(refresh);
                    }}
                  >
                    <ArrowDown className="h-3.5 w-3.5" strokeWidth={2} />
                    <span className="flex-1">Move table down</span>
                  </button>
                  <div className="flowr-menu-divider" />
                  <button
                    type="button"
                    role="menuitem"
                    className="flowr-menu-item-danger"
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => {
                      selectTableCell(editor, table, 0, 0);
                      editor.chain().focus().deleteTable().run();
                      setSettingsMenu(null);
                      hoverRef.current = null;
                      setCornerHotState(false);
                      requestAnimationFrame(refresh);
                    }}
                  >
                    <Trash2 className="h-3.5 w-3.5" strokeWidth={2} />
                    <span className="flex-1">Delete table</span>
                  </button>
                </div>
                {settingsMenu.sub && settingsSubPos ? (
                  <div
                    role="menu"
                    aria-label={settingsMenu.sub === 'align' ? 'Table alignment' : 'Table borders'}
                    data-popup-state="open"
                    data-popup-motion={settingsSubPos.left < settingsMenu.x ? 'left' : 'right'}
                    className="flowr-menu fixed z-[131] min-w-[160px]"
                    style={{ left: settingsSubPos.left, top: settingsSubPos.top }}
                    onMouseDown={(e) => e.stopPropagation()}
                  >
                    {settingsMenu.sub === 'align'
                      ? (
                          [
                            ['left', 'Left'],
                            ['center', 'Center'],
                            ['right', 'Right'],
                          ] as const
                        ).map(([value, label]) => (
                          <button
                            key={value}
                            type="button"
                            role="menuitemradio"
                            aria-checked={settingsAlign === value}
                            className="flowr-menu-item"
                            onMouseDown={(e) => e.preventDefault()}
                            onClick={() =>
                              applyTableSetting(table, {
                                textAlign: value === 'left' ? null : value,
                              })
                            }
                          >
                            <span className="flex-1">{label}</span>
                            {settingsAlign === value ? (
                              <Check className="flowr-menu-check h-3.5 w-3.5" strokeWidth={2.4} />
                            ) : null}
                          </button>
                        ))
                      : (
                          [
                            ['grid', 'All borders'],
                            ['horizontal', 'Horizontal only'],
                            ['none', 'No borders'],
                          ] as const
                        ).map(([value, label]) => (
                          <button
                            key={value}
                            type="button"
                            role="menuitemradio"
                            aria-checked={settingsBorder === value}
                            className="flowr-menu-item"
                            onMouseDown={(e) => e.preventDefault()}
                            onClick={() =>
                              applyTableSetting(table, {
                                tableBorder: value === 'grid' ? null : value,
                              })
                            }
                          >
                            <span className="flex-1">{label}</span>
                            {settingsBorder === value ? (
                              <Check className="flowr-menu-check h-3.5 w-3.5" strokeWidth={2.4} />
                            ) : null}
                          </button>
                        ))}
                  </div>
                ) : null}
              </div>
            );
          })()
        : null}
    </div>,
    document.body,
  );
}
