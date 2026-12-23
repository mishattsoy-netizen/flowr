"use client";

import { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import type { Editor } from '@tiptap/react';
import {
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  GripHorizontal,
  GripVertical,
  Plus,
  Table as TableIcon,
  Trash2,
} from 'lucide-react';
import { cn } from '@/lib/utils';
import { Tooltip } from '@/components/layout/Tooltip';

interface CellRef {
  table: HTMLTableElement;
  row: number;
  col: number;
}

interface TableGeometry {
  cell: CellRef;
  tableRect: DOMRect;
  rowRect: DOMRect;
  colRect: DOMRect;
  cellRect: DOMRect;
  rowCount: number;
  colCount: number;
}

type HandleKind = 'row' | 'col';

interface DragState {
  kind: HandleKind;
  from: number;
  target: number;
}

interface MenuState {
  kind: HandleKind;
  index: number;
  table: HTMLTableElement;
  x: number;
  y: number;
  rowCount: number;
  colCount: number;
}

const clamp = (v: number, min: number, max: number) => Math.min(Math.max(v, min), max);
const HIT = 'td, th';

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

function geometryFor(ref: CellRef): TableGeometry | null {
  const cellRef = validCell(ref);
  if (!cellRef) return null;
  const { table, row, col } = cellRef;
  const rowEl = table.rows[row];
  const cellEl = rowEl.cells[col];
  const tableRect = table.getBoundingClientRect();
  const rowRect = rowEl.getBoundingClientRect();
  const cellRect = cellEl.getBoundingClientRect();
  const firstRowCell = table.rows[0]?.cells[col] ?? cellEl;
  const colRect = firstRowCell.getBoundingClientRect();
  return {
    cell: cellRef,
    tableRect,
    rowRect,
    colRect,
    cellRect,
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
  for (let i = 0; i < editor.state.doc.childCount; i++) {
    const node = editor.state.doc.child(i);
    if (node.type.name === 'table') {
      if (seen === domIndex) return { pos, node, index: domIndex };
      seen++;
    }
    pos += node.nodeSize;
  }
  return null;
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

interface TableMenuItem {
  id: string;
  label: string;
  icon: typeof ArrowUp;
  disabled: boolean;
  danger?: boolean;
}

function tableMenuRows(
  kind: HandleKind,
  index: number,
  rowCount: number,
  colCount: number,
): TableMenuItem[] {
  if (kind === 'row') {
    return [
      { id: 'row-above', label: 'Insert row above', icon: ArrowUp, disabled: false },
      { id: 'row-below', label: 'Insert row below', icon: ArrowDown, disabled: false },
      { id: 'row-up', label: 'Move row up', icon: ArrowUp, disabled: index <= 0 },
      { id: 'row-down', label: 'Move row down', icon: ArrowDown, disabled: index >= rowCount - 1 },
      { id: 'delete-row', label: 'Delete row', icon: Trash2, danger: true, disabled: rowCount <= 1 },
    ];
  }
  return [
    { id: 'col-left', label: 'Insert column left', icon: ArrowLeft, disabled: false },
    { id: 'col-right', label: 'Insert column right', icon: ArrowRight, disabled: false },
    { id: 'col-up', label: 'Move column left', icon: ArrowLeft, disabled: index <= 0 },
    { id: 'col-down', label: 'Move column right', icon: ArrowRight, disabled: index >= colCount - 1 },
    { id: 'delete-col', label: 'Delete column', icon: Trash2, danger: true, disabled: colCount <= 1 },
  ];
}

export function TableChrome({ editor }: { editor: Editor }) {
  const [geo, setGeo] = useState<TableGeometry | null>(null);
  const [dragging, setDragging] = useState<DragState | null>(null);
  const [menu, setMenu] = useState<MenuState | null>(null);
  const hoverRef = useRef<CellRef | null>(null);
  const menuRef = useRef<HTMLDivElement>(null);

  const refresh = useCallback(() => {
    if (!editor.isEditable) {
      setGeo(null);
      return;
    }
    let g: TableGeometry | null = null;
    if (hoverRef.current) {
      g = geometryFor(hoverRef.current);
      if (!g) hoverRef.current = null;
    }
    if (!g) {
      const active = activeCellRef(editor);
      if (active) g = geometryFor(active);
    }
    setGeo(g);
  }, [editor]);

  useEffect(() => {
    const dom = editor.view.dom as HTMLElement;

    const onMove = (e: MouseEvent) => {
      const target = e.target as Element | null;
      if (!target) return;
      if (target.closest?.('[data-flowr-table-chrome]')) return;
      if (target instanceof Node && dom.contains(target)) {
        const ref = cellRefFromElement(target);
        if (ref && dom.contains(ref.table)) {
          const prev = hoverRef.current;
          if (prev && prev.table === ref.table && prev.row === ref.row && prev.col === ref.col) {
            return;
          }
          hoverRef.current = ref;
          refresh();
          return;
        }
      }
      if (hoverRef.current) {
        hoverRef.current = null;
        refresh();
      }
    };

    const onScroll = () => refresh();
    document.addEventListener('mousemove', onMove);
    document.addEventListener('scroll', onScroll, true);
    window.addEventListener('resize', onScroll);
    editor.on('transaction', onScroll);
    editor.on('selectionUpdate', onScroll);
    refresh();
    return () => {
      document.removeEventListener('mousemove', onMove);
      document.removeEventListener('scroll', onScroll, true);
      window.removeEventListener('resize', onScroll);
      editor.off('transaction', onScroll);
      editor.off('selectionUpdate', onScroll);
    };
  }, [editor, refresh]);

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
    (kind: HandleKind, index: number, table: HTMLTableElement, rect: DOMRect, rowCount: number, colCount: number) => {
      const width = 218;
      const height = 244;
      const x = clamp(rect.left - 6, 8, Math.max(8, window.innerWidth - width - 8));
      let y = rect.bottom + 8;
      if (y + height > window.innerHeight - 8) y = Math.max(8, rect.top - height - 8);
      setMenu({ kind, index, table, x, y, rowCount, colCount });
    },
    [],
  );

  const beginHandle = useCallback(
    (e: React.MouseEvent<HTMLButtonElement>, kind: HandleKind, index: number, table: HTMLTableElement) => {
      if (e.button !== 0) return;
      e.preventDefault();
      e.stopPropagation();
      const rect = e.currentTarget.getBoundingClientRect();
      const rows = table.rows.length;
      const cols = table.rows[index >= 0 ? Math.min(index, rows - 1) : 0]?.cells.length ?? 1;
      const startX = e.clientX;
      const startY = e.clientY;
      let active = false;
      let target = index;

      const onMove = (ev: MouseEvent) => {
        if (!active && Math.hypot(ev.clientX - startX, ev.clientY - startY) < 4) return;
        if (!active) {
          active = true;
          setMenu(null);
          setDragging({ kind, from: index, target: index });
          document.body.style.cursor = kind === 'row' ? 'grabbing' : 'ew-resize';
          document.body.style.userSelect = 'none';
        }
        const el = document.elementFromPoint(ev.clientX, ev.clientY);
        const ref = cellRefFromElement(el);
        if (ref && ref.table === table) {
          const idx = kind === 'row' ? ref.row : ref.col;
          if (idx !== target) {
            target = idx;
            setDragging({ kind, from: index, target: idx });
          }
          hoverRef.current = ref;
          refresh();
        }
      };

      const onUp = () => {
        window.removeEventListener('mousemove', onMove);
        window.removeEventListener('mouseup', onUp);
        document.body.style.cursor = '';
        document.body.style.userSelect = '';
        setDragging(null);
        if (active) {
          if (target !== index) reorderTable(editor, table, kind, index, target);
          requestAnimationFrame(refresh);
        } else {
          openMenu(kind, index, table, rect, rows, cols);
        }
      };

      window.addEventListener('mousemove', onMove);
      window.addEventListener('mouseup', onUp);
    },
    [editor, openMenu, refresh],
  );

  const runMenuAction = useCallback(
    (id: string) => {
      if (!menu) return;
      const { kind, index, table } = menu;
      const selectRow = kind === 'row' ? index : 0;
      const selectCol = kind === 'col' ? index : 0;
      selectTableCell(editor, table, selectRow, selectCol);
      const chain = editor.chain().focus();
      setMenu(null);

      if (id === 'row-above') chain.addRowBefore().run();
      else if (id === 'row-below') chain.addRowAfter().run();
      else if (id === 'delete-row') chain.deleteRow().run();
      else if (id === 'col-left') chain.addColumnBefore().run();
      else if (id === 'col-right') chain.addColumnAfter().run();
      else if (id === 'delete-col') chain.deleteColumn().run();
      else if (id === 'row-up') {
        reorderTable(editor, table, 'row', index, Math.max(0, index - 1));
      } else if (id === 'row-down') {
        reorderTable(editor, table, 'row', index, Math.min(menu.rowCount - 1, index + 1));
      } else if (id === 'col-up') {
        reorderTable(editor, table, 'col', index, Math.max(0, index - 1));
      } else if (id === 'col-down') {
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

  if (!geo) return null;

  const {
    tableRect,
    rowRect,
    colRect,
    cellRect,
    cell,
    rowCount,
    colCount,
  } = geo;
  const visible =
    tableRect.bottom > 0 &&
    tableRect.top < window.innerHeight &&
    tableRect.right > 0 &&
    tableRect.left < window.innerWidth;
  if (!visible) return null;

  const isDraggingRow = dragging?.kind === 'row';
  const isDraggingCol = dragging?.kind === 'col';

  const colHandleLeft = clamp(colRect.left + colRect.width / 2 - 14, 4, window.innerWidth - 32);
  const colHandleTop = Math.max(4, tableRect.top - 22);
  const rowHandleLeft = Math.max(4, tableRect.left - 28);
  const rowHandleTop = rowRect.top + rowRect.height / 2 - 12;
  const addColLeft = Math.min(tableRect.right + 8, window.innerWidth - 32);
  const addColTop = clamp(tableRect.top + 6, 4, window.innerHeight - 32);
  const addRowLeft = Math.max(4, tableRect.left);
  const addRowTop = Math.min(tableRect.bottom + 8, window.innerHeight - 32);

  return createPortal(
    <div
      data-flowr-table-chrome
      className="pointer-events-none fixed inset-0 z-[80]"
      aria-hidden={false}
    >
      {/* Column highlight */}
      <div
        className="pointer-events-none fixed rounded-[4px] transition-[background-color,box-shadow] duration-100"
        style={{
          left: colRect.left,
          top: tableRect.top,
          width: colRect.width,
          height: tableRect.height,
          background: isDraggingCol
            ? 'rgba(77,163,255,0.10)'
            : 'rgba(77,163,255,0.035)',
          boxShadow: isDraggingCol ? 'inset 0 0 0 1.5px rgba(77,163,255,0.8)' : undefined,
        }}
      />
      {/* Row highlight */}
      <div
        className="pointer-events-none fixed rounded-[4px] transition-[background-color,box-shadow] duration-100"
        style={{
          left: tableRect.left,
          top: rowRect.top,
          width: tableRect.width,
          height: rowRect.height,
          background: isDraggingRow
            ? 'rgba(77,163,255,0.10)'
            : 'rgba(77,163,255,0.035)',
          boxShadow: isDraggingRow ? 'inset 0 0 0 1.5px rgba(77,163,255,0.8)' : undefined,
        }}
      />
      {/* Active / hovered cell outline */}
      <div
        className="pointer-events-none fixed rounded-[2px]"
        style={{
          left: cellRect.left,
          top: cellRect.top,
          width: cellRect.width,
          height: cellRect.height,
          boxShadow: 'inset 0 0 0 1.5px rgba(77,163,255,0.55)',
        }}
      />

      {/* Column handle above the column */}
      <div
        className="pointer-events-auto fixed"
        style={{ left: colHandleLeft, top: colHandleTop }}
      >
        <Tooltip content="Click for column options · drag to move" delay={350} ignoreSuppression>
          <button
            type="button"
            aria-label="Column options"
            onMouseDown={(e) => beginHandle(e, 'col', cell.col, cell.table)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                openMenu('col', cell.col, cell.table, e.currentTarget.getBoundingClientRect(), rowCount, colCount);
              }
            }}
            className="flex h-[18px] w-8 cursor-grab items-center justify-center rounded-[6px] border border-[var(--bone-12)] bg-[#242423] text-[var(--bone-50)] shadow-[0_2px_8px_rgba(0,0,0,0.25)] transition-colors hover:bg-[var(--bone-10)] hover:text-[var(--bone-100)] active:cursor-grabbing"
          >
            <GripHorizontal className="h-3.5 w-3.5" strokeWidth={2.2} />
          </button>
        </Tooltip>
      </div>

      {/* Row handle left of the row */}
      <div
        className="pointer-events-auto fixed"
        style={{ left: rowHandleLeft, top: rowHandleTop }}
      >
        <Tooltip content="Click for row options · drag to move" delay={350} ignoreSuppression>
          <button
            type="button"
            aria-label="Row options"
            onMouseDown={(e) => beginHandle(e, 'row', cell.row, cell.table)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                openMenu('row', cell.row, cell.table, e.currentTarget.getBoundingClientRect(), rowCount, colCount);
              }
            }}
            className="flex h-6 w-6 cursor-grab items-center justify-center rounded-[6px] text-[var(--bone-40)] transition-colors hover:bg-[var(--hover-bg)] hover:text-[var(--bone-100)] active:cursor-grabbing"
          >
            <GripVertical className="h-4 w-4" strokeWidth={2.2} />
          </button>
        </Tooltip>
      </div>

      {/* Add column (right edge) */}
      <div
        className="pointer-events-auto fixed"
        style={{ left: addColLeft, top: addColTop }}
      >
        <Tooltip content="Add column" delay={350} ignoreSuppression>
          <button
            type="button"
            aria-label="Add column"
            onClick={addColumnAfterLast}
            onMouseDown={(e) => e.preventDefault()}
            className="flex h-6 w-6 items-center justify-center rounded-full border border-[var(--bone-12)] bg-[#242423] text-[var(--bone-60)] transition-colors hover:bg-[var(--bone-10)] hover:text-[var(--bone-100)]"
          >
            <Plus className="h-3.5 w-3.5" strokeWidth={2.2} />
          </button>
        </Tooltip>
      </div>

      {/* Add row (below-left) */}
      <div
        className="pointer-events-auto fixed"
        style={{ left: addRowLeft, top: addRowTop }}
      >
        <Tooltip content="Add row" delay={350} ignoreSuppression>
          <button
            type="button"
            aria-label="Add row"
            onClick={addRowAfterLast}
            onMouseDown={(e) => e.preventDefault()}
            className="flex h-6 w-6 items-center justify-center rounded-full border border-[var(--bone-12)] bg-[#242423] text-[var(--bone-60)] transition-colors hover:bg-[var(--bone-10)] hover:text-[var(--bone-100)]"
          >
            <Plus className="h-3.5 w-3.5" strokeWidth={2.2} />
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
            className="flowr-menu fixed z-[130] w-[218px]"
            style={{ left: menu.x, top: menu.y }}
            onMouseDown={(e) => e.stopPropagation()}
          >
            <div className="px-2.5 pb-1 pt-1.5 text-[11px] font-medium text-[var(--bone-60)]">
              {menu.kind === 'row' ? 'Row options' : 'Column options'}
            </div>
            {tableMenuRows(menu.kind, menu.index, menu.rowCount, menu.colCount).map((item) => {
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
    </div>,
    document.body,
  );
}
