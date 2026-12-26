"use client";

import { useStore } from '@/data/store';
import { requestDelete } from '@/data/deleteActions';
import type { SidebarSectionId } from '@/data/store';
import { isDesktop } from '@/lib/env';
import { Star, Link2, FolderInput, Trash2, Minus, Edit2, Copy, Palette, ChevronRight, ChevronDown, ArrowUp, ArrowDown, EyeOff, Eye, LayoutPanelLeft, Grid, Type, Calendar, Layers, Settings, Plus, Check, ExternalLink, PanelLeftClose, PanelLeftOpen, Pin, FolderOpen, File, MoreVertical, Columns2, BookOpen, Pencil, Download, FileCode, FileText, FileJson, Globe } from 'lucide-react';
import { cn } from '@/lib/utils';
import { createPortal } from 'react-dom';
import { useCallback, useEffect, useRef, useState } from 'react';
import { IconPicker } from './IconPicker';
import { usePopupLayer, usePopupPresence } from '@/components/ui/menu';
import { switchVaultAndReload, vaultClient, type VaultListing } from '@/data/vaultClient';
import { copyEntityPath } from '@/lib/copyPath';
import {
  exportNoteHtml,
  exportNoteJson,
  exportNoteMarkdown,
  exportNoteText,
  noteBlocksFromMarkdown,
} from '@/lib/noteExport';

interface MenuItem {
  icon?: React.ReactNode;
  label?: string;
  onClick?: () => void;
  danger?: boolean;
  hidden?: boolean;
  isDivider?: boolean;
  children?: MenuItem[];
  selected?: boolean;
  hideCheckmark?: boolean;
  rightElement?: React.ReactNode;
  keepOpen?: boolean;
  /** Single-key shortcut shown as a keycap at the right of the row (Claude-style menu shortcut). */
  kbd?: string;
}

/** Keys that trigger a visible menu item while the menu is open (P = pin, R = rename, …). */
function MenuShortcutKeys({ items, closeMenu }: { items: MenuItem[]; closeMenu: () => void }) {
  const itemsRef = useRef(items);
  itemsRef.current = items;
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      const key = e.key.toLowerCase();
      const hit = itemsRef.current.find(
        (it) => it.kbd && it.kbd.toLowerCase() === key && !it.hidden && !it.isDivider && it.onClick,
      );
      if (!hit || !hit.onClick) return;
      e.preventDefault();
      e.stopPropagation();
      hit.onClick();
      if (!hit.keepOpen) closeMenu();
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [closeMenu]);
  return null;
}

function MenuItemsList({ 
  items, 
  closeMenu, 
  depth = 0 
}: { 
  items: MenuItem[]; 
  closeMenu: () => void; 
  depth?: number 
}) {
  const [openIndex, setOpenIndex] = useState<number | null>(null);

  return (
    <>
      {items.map((item, i) => (
        <MenuItemComponent 
          key={i} 
          item={item} 
          isOpen={openIndex === i}
          instantOpen={openIndex !== null}
          onOpen={() => setOpenIndex(i)}
          onClose={() => setOpenIndex((cur) => (cur === i ? null : cur))}
          closeMenu={closeMenu} 
          depth={depth} 
        />
      ))}
    </>
  );
}

function MenuItemComponent({ 
  item, 
  isOpen,
  instantOpen = false,
  onOpen,
  onClose,
  closeMenu, 
  depth = 0 
}: { 
  item: MenuItem; 
  isOpen: boolean;
  /** Another submenu in this list is already open: open this one immediately on hover. */
  instantOpen?: boolean;
  onOpen: () => void;
  onClose: () => void;
  closeMenu: () => void; 
  depth?: number 
}) {
  const [subMenuPos, setSubMenuPos] = useState({ x: 0, y: 0 });
  const [flipped, setFlipped] = useState(false);
  const itemRef = useRef<HTMLDivElement>(null);
  const openTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const closeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const clearTimers = useCallback(() => {
    if (openTimerRef.current) { clearTimeout(openTimerRef.current); openTimerRef.current = null; }
    if (closeTimerRef.current) { clearTimeout(closeTimerRef.current); closeTimerRef.current = null; }
  }, []);
  useEffect(() => clearTimers, [clearTimers]);

  // Escape closes just the open submenu (capture + stopImmediatePropagation so the
  // parent menu's own Escape handler doesn't also fire on the same key press).
  useEffect(() => {
    if (!isOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.preventDefault();
      e.stopImmediatePropagation();
      clearTimers();
      onClose();
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [isOpen, onClose, clearTimers]);

  if (item.hidden) return null;

  if (item.isDivider) {
    return <div className="flowr-menu-divider" />;
  }

  const placeSubmenu = () => {
    const row = itemRef.current;
    const rect = row?.getBoundingClientRect();
    if (!row || !rect) return;
    const panel = row.closest('.flowr-menu')?.getBoundingClientRect();
    const panelLeft = panel ? panel.left : rect.left;
    const panelRight = panel ? panel.right : rect.right;
    const width = 180;
    const flip = panelRight - 4 + width > window.innerWidth - 8;
    const y = Math.max(8, Math.min(rect.top - 4, window.innerHeight - 8 - 100));
    setFlipped(flip);
    setSubMenuPos({ x: flip ? Math.max(8, panelLeft + 4 - width) : panelRight - 4, y });
  };

  const openNow = () => {
    clearTimers();
    placeSubmenu();
    onOpen();
  };

  // Hover submenu with intent: a short delay before opening, a longer grace period before
  // closing so the pointer can travel into the submenu (WCAG 1.4.13 — hoverable/persistent).
  const handleMouseEnter = () => {
    if (!item.children) return;
    if (closeTimerRef.current) { clearTimeout(closeTimerRef.current); closeTimerRef.current = null; }
    if (isOpen || openTimerRef.current) return;
    // Instant switch: once a sibling submenu is showing, moving to another row swaps at once.
    if (instantOpen) { openNow(); return; }
    openTimerRef.current = setTimeout(() => { openTimerRef.current = null; openNow(); }, 90);
  };
  const handleMouseLeave = () => {
    if (!item.children) return;
    if (openTimerRef.current) { clearTimeout(openTimerRef.current); openTimerRef.current = null; }
    if (!isOpen || closeTimerRef.current) return;
    closeTimerRef.current = setTimeout(() => { closeTimerRef.current = null; onClose(); }, 150);
  };

  const handleToggle = (e: React.MouseEvent) => {
    if (item.children && itemRef.current) {
      e.stopPropagation();
      if (isOpen) { clearTimers(); onClose(); }
      else openNow();
    } else if (item.onClick) {
      item.onClick();
      if (!item.keepOpen) {
        closeMenu();
      }
    }
  };

  return (
    <div 
      ref={itemRef}
      className="relative flex flex-col w-full"
      onMouseEnter={handleMouseEnter}
      onMouseLeave={handleMouseLeave}
    >
      <div
        role="menuitem"
        aria-haspopup={item.children ? 'menu' : undefined}
        aria-expanded={item.children ? isOpen : undefined}
        tabIndex={0}
        onClick={handleToggle}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ' || (item.children && e.key === 'ArrowRight')) {
            e.preventDefault();
            handleToggle(e as unknown as React.MouseEvent);
          } else if (item.children && isOpen && e.key === 'ArrowLeft') {
            e.preventDefault();
            clearTimers();
            onClose();
          }
        }}
        className={cn(
          "flowr-menu-item group",
          item.danger && "flowr-menu-item-danger",
          isOpen && "bg-[var(--hover-bg)] text-[var(--bone-100)]",
          item.selected && "bg-[var(--hover-bg)] text-[var(--bone-100)]"
        )}
      >
        {item.icon && <div className="w-4 h-4 shrink-0">{item.icon}</div>}
        <span className="flex-1 text-left tracking-wide">{item.label}</span>
        {item.kbd && (
          <span className="ml-2 shrink-0 rounded-[4px] px-1.5 py-[1px] text-[11px] leading-none tracking-wide text-[var(--bone-35)]">
            {item.kbd}
          </span>
        )}
        {item.selected && !item.hideCheckmark && <Check strokeWidth={2.4} className="flowr-menu-check w-3.5 h-3.5 shrink-0" />}
        {item.rightElement}
        {item.children && <ChevronRight strokeWidth={2} className="w-3.5 h-3.5 opacity-70" />}
      </div>

      {item.children && isOpen && typeof document !== 'undefined' && createPortal(
        <div 
          className="flowr-menu fixed z-[310] min-w-[180px]"
          data-popup-state="open"
          style={{ 
            left: subMenuPos.x, 
            top: subMenuPos.y,
            '--popup-origin': flipped ? 'top right' : 'top left',
          } as React.CSSProperties}
          onMouseEnter={clearTimers}
          role="menu"
        >
          <span
            className="flowr-submenu-bridge"
            data-side={flipped ? 'left' : 'right'}
            aria-hidden="true"
          />
          <MenuItemsList 
            items={item.children} 
            closeMenu={closeMenu} 
            depth={depth + 1} 
          />
        </div>,
        document.body,
      )}
    </div>
  );
}

export function ContextMenu() {
  const {
    contextMenu,
    entities,
    favoriteIds,
    toggleFavorite,
    duplicateEntity,
    openModal,
    closeContextMenu,
    setEditingEntityId,
    setSectionSortMode,
    setActiveEntityId,
    setSectionItemLimit,
    toggleEntityVisibility,
    moveEntityInList,
    insertSidebarDivider,
    sidebarSectionSettings,
    hiddenEntityIds,
    hiddenTaskFilterFolderIds,
    toggleTaskFilterFolderHidden,
    activeEntityId,
    collapsedIds,
    toggleCollapsed,
    addTab,
    toggleSidebar,
    toggleSidebarPinned,
    isSidebarPinned,
    setReadMode,
  } = useStore();
  const readModeStates = useStore(state => state.readModeStates);
  const selectedSidebarIds = useStore(state => state.selectedSidebarIds);
  const clearSelectedSidebarIds = useStore(state => state.clearSelectedSidebarIds);
  const deleteEntity = useStore(state => state.deleteEntity);
  const ref = useRef<HTMLDivElement>(null);

  // Keep rendering the last menu for its exit animation after the store clears it.
  const presence = usePopupPresence(!!contextMenu);
  // Only one floating popup may be open: opening this menu closes any other open popup.
  usePopupLayer(!!contextMenu, closeContextMenu);
  const lastMenuRef = useRef(contextMenu);
  if (contextMenu) lastMenuRef.current = contextMenu;
  const menu = contextMenu ?? lastMenuRef.current;

  const [adjustedPos, setAdjustedPos] = useState({ x: 0, y: 0 });
  const [pickerEntityId, setPickerEntityId] = useState<string | null>(null);
  const [vaultList, setVaultList] = useState<VaultListing[] | null>(null);
  const [vaultOptionsPath, setVaultOptionsPath] = useState<string | null>(null);
  const [vaultOptionsPos, setVaultOptionsPos] = useState({ x: 0, y: 0 });
  const [vaultDeleteConfirm, setVaultDeleteConfirm] = useState<string | null>(null);
  const [vaultActionBusy, setVaultActionBusy] = useState<string | null>(null);
  // Vault "…" options: a side submenu that opens on hover (90ms intent, 150ms close grace)
  // or on click, and stays open while the pointer is inside the popover.
  const vaultOptOpenRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const vaultOptCloseRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const clearVaultOptTimers = useCallback(() => {
    if (vaultOptOpenRef.current) { clearTimeout(vaultOptOpenRef.current); vaultOptOpenRef.current = null; }
    if (vaultOptCloseRef.current) { clearTimeout(vaultOptCloseRef.current); vaultOptCloseRef.current = null; }
  }, []);
  useEffect(() => clearVaultOptTimers, [clearVaultOptTimers]);
  const openVaultOptionsFor = (path: string, el: HTMLElement) => {
    clearVaultOptTimers();
    // Same side-submenu rule as every other submenu: flush on the parent menu's edge, row top.
    const row = el.closest('.flowr-menu-item');
    const rowRect = (row ?? el).getBoundingClientRect();
    const panel = el.closest('.flowr-menu')?.getBoundingClientRect();
    const panelLeft = panel ? panel.left : rowRect.left;
    const panelRight = panel ? panel.right : rowRect.right;
    const width = 160;
    const flip = panelRight - 4 + width > window.innerWidth - 8;
    setVaultOptionsPos({
      x: flip ? Math.max(8, panelLeft + 4 - width) : panelRight - 4,
      y: Math.max(8, Math.min(rowRect.top - 4, window.innerHeight - 8 - 96)),
    });
    setVaultDeleteConfirm(null);
    setVaultOptionsPath(path);
  };
  const hoverVaultChip = (path: string, el: HTMLElement) => {
    if (vaultOptCloseRef.current) { clearTimeout(vaultOptCloseRef.current); vaultOptCloseRef.current = null; }
    if (vaultOptionsPath === path) return;
    if (vaultOptOpenRef.current) { clearTimeout(vaultOptOpenRef.current); vaultOptOpenRef.current = null; }
    if (vaultOptionsPath) { openVaultOptionsFor(path, el); return; }
    vaultOptOpenRef.current = setTimeout(() => { vaultOptOpenRef.current = null; openVaultOptionsFor(path, el); }, 90);
  };
  const leaveVaultChip = () => {
    if (vaultOptOpenRef.current) { clearTimeout(vaultOptOpenRef.current); vaultOptOpenRef.current = null; }
    if (!vaultOptionsPath) return;
    vaultOptCloseRef.current = setTimeout(() => { vaultOptCloseRef.current = null; setVaultOptionsPath(null); }, 150);
  };
  const keepVaultOptions = () => {
    if (vaultOptCloseRef.current) { clearTimeout(vaultOptCloseRef.current); vaultOptCloseRef.current = null; }
  };

  // Vault switcher menu: load the registered vault folders each time it opens.
  useEffect(() => {
    if (!contextMenu || contextMenu.source !== 'vault') return;
    let cancelled = false;
    vaultClient
      .listVaults()
      .then((res) => {
        if (!cancelled) setVaultList(res.vaults);
      })
      .catch(() => {
        /* keep last list */
      });
    return () => {
      cancelled = true;
    };
  }, [contextMenu]);
  
  const showIconPicker = pickerEntityId !== null && pickerEntityId === contextMenu?.entityId;

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      const target = e.target as Element | null;
      if (target?.closest?.('[data-vault-options]')) return;
      if (ref.current && !ref.current.contains(e.target as Node)) {
        if (!showIconPicker) {
          closeContextMenu();
        }
      }
    };
    if (contextMenu) {
      document.addEventListener('mousedown', handleClickOutside);
    }
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, [contextMenu, closeContextMenu, showIconPicker]);

  // Escape closes the whole menu — unless an open submenu already consumed the key
  // (it listens in the capture phase and stops propagation).
  useEffect(() => {
    if (!contextMenu) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.defaultPrevented) return;
      e.preventDefault();
      if (vaultOptionsPath) { setVaultOptionsPath(null); return; }
      closeContextMenu();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [contextMenu, closeContextMenu, vaultOptionsPath]);

  useEffect(() => {
    const el = ref.current;
    if (contextMenu && el) {
      // Place from layout size (offsetWidth/Height) — never the animated rect — and re-place
      // whenever the menu's own height changes (e.g. the vault list arriving after first open),
      // so a menu that opens upward always sits above its trigger.
      const place = () => {
        const width = el.offsetWidth;
        const height = el.offsetHeight;
        const padding = 12;
        let x = contextMenu.x;
        let y = contextMenu.y;

        // Shift menu upwards if it's the spaces menu (footer trigger)
        if (contextMenu.source === 'vault') {
          y -= (height + padding);
        }

        if (x + width > window.innerWidth - padding) {
          x = window.innerWidth - width - padding;
        }
        if (y + height > window.innerHeight - padding) {
          y = window.innerHeight - height - padding;
        }
        if (y < padding) {
          y = padding;
        }

        setAdjustedPos((prev) => (prev.x === x && prev.y === y ? prev : { x, y }));
      };
      place();
      const ro = new ResizeObserver(place);
      ro.observe(el);
      return () => ro.disconnect();
    } else if (contextMenu) {
      setAdjustedPos({ x: contextMenu.x, y: contextMenu.y });
    } else if (!presence.mounted) {
      // Reset only once the exit animation has finished — zeroing the position mid-close
      // would remove the data-popup-state attribute and cut the animation off.
      setAdjustedPos({ x: 0, y: 0 });
    }
  }, [contextMenu, presence.mounted]);

  useEffect(() => {
    if (!contextMenu) {
      setPickerEntityId(null);
      setVaultOptionsPath(null);
    }
  }, [contextMenu]);

  if (!presence.mounted || !menu) return null;

  // Handle case where entityId might be a sectionId instead of an entityId
  const systemPages = ['dashboard', 'chat', 'tracker'];
  const entity = entities.find(e => e.id === menu.entityId);
  const isSectionMenu = menu.source === 'sidebar-section';
  const isVaultMenu = menu.source === 'vault';
  const isSidebarToggle = menu.source === 'sidebar-toggle';
  const isSystemMenu = systemPages.includes(menu.entityId as string);

  if (!isSectionMenu && !isVaultMenu && !isSidebarToggle && !isSystemMenu && !entity) return null;

  const getItems = (): MenuItem[] => {
    if (isSectionMenu) {
      const sectionId = menu.entityId as SidebarSectionId;
      const settings = sidebarSectionSettings[sectionId];
      
      return [
        {
          label: 'Sort By',
          icon: <Grid className="w-4 h-4" />,
          children: [
            { 
              label: 'Last Edited', 
              icon: <Calendar className="w-4 h-4" />, 
              onClick: () => setSectionSortMode(sectionId, 'lastModified'),
              selected: settings.sortMode === 'lastModified'
            },
            { 
              label: 'Alphabetical', 
              icon: <Type className="w-4 h-4" />, 
              onClick: () => setSectionSortMode(sectionId, 'alphabetical'),
              selected: settings.sortMode === 'alphabetical'
            },
            { 
              label: 'Manual', 
              icon: <LayoutPanelLeft className="w-4 h-4" />, 
              onClick: () => setSectionSortMode(sectionId, 'manual'),
              selected: settings.sortMode === 'manual'
            },
          ]
        },
        { isDivider: true, hidden: !activeEntityId },
        {
          label: 'Move Up',
          icon: <ArrowUp className="w-4 h-4" />,
          onClick: () => { if (activeEntityId) moveEntityInList(activeEntityId, 'up'); },
          hidden: !activeEntityId
        },
        {
          label: 'Move Down',
          icon: <ArrowDown className="w-4 h-4" />,
          onClick: () => { if (activeEntityId) moveEntityInList(activeEntityId, 'down'); },
          hidden: !activeEntityId
        },
        {
          label: 'Hide',
          icon: <EyeOff className="w-4 h-4" />,
          onClick: () => { if (activeEntityId) toggleEntityVisibility(activeEntityId); },
          hidden: !activeEntityId
        },
        {
          label: 'Show Hidden',
          icon: <Eye className="w-4 h-4" />,
          onClick: () => { 
            if (hiddenEntityIds.length > 0) {
              hiddenEntityIds.forEach(id => toggleEntityVisibility(id));
            }
          }
        },
        { isDivider: true },
        {
          label: 'Sidebar Settings',
          icon: <Settings className="w-4 h-4" />,
          onClick: () => { openModal({ kind: 'settings' }); closeContextMenu(); },
        },
      ].filter(item => !item.hidden);
    }

    if (isVaultMenu) {
      return [
        ...(vaultList ?? []).map((v) => ({
          icon: <FolderOpen strokeWidth={2} className="w-4 h-4" />,
          label: v.name,
          selected: v.active,
          hideCheckmark: true,
          rightElement: (
            <span className="flex items-center gap-1.5">
              {v.isDefault ? <span className="text-[11px] text-[var(--bone-60)]">Default</span> : null}
              <button
                type="button"
                aria-label={`Vault options: ${v.name}`}
                data-active={vaultOptionsPath === v.path ? 'true' : undefined}
                onMouseEnter={(e) => hoverVaultChip(v.path, e.currentTarget)}
                onMouseLeave={leaveVaultChip}
                onClick={(e) => {
                  e.stopPropagation();
                  openVaultOptionsFor(v.path, e.currentTarget as HTMLElement);
                }}
                className="chip-btn opacity-0 group-hover:opacity-100 focus-visible:opacity-100"
              >
                <MoreVertical strokeWidth={2} className="block h-3.5 w-3.5" />
              </button>
            </span>
          ),
          onClick: () => {
            if (v.active) {
              closeContextMenu();
              return;
            }
            void switchVaultAndReload(v.path).catch(() => closeContextMenu());
          },
        })),
        { isDivider: true },
        {
          label: 'Add existing vault',
          icon: <FolderInput strokeWidth={2} className="w-4 h-4" />,
          onClick: () => {
            openModal({ kind: 'addVault' });
            closeContextMenu();
          },
        },
        {
          label: 'New vault',
          icon: <Plus strokeWidth={2} className="w-4 h-4" />,
          onClick: () => {
            openModal({ kind: 'newVault' });
            closeContextMenu();
          },
        },
      ] as MenuItem[];
    }

    if (isSidebarToggle) {
      return [
        {
          icon: useStore.getState().isSidebarCollapsed
            ? <PanelLeftOpen strokeWidth={2} className="w-4 h-4" />
            : <PanelLeftClose strokeWidth={2} className="w-4 h-4" />,
          label: 'Toggle Sidebar',
          onClick: () => { toggleSidebar(); closeContextMenu(); },
        },
        {
          icon: <Pin strokeWidth={2} className="w-4 h-4" />,
          label: isSidebarPinned ? 'Auto-collapse Sidebar' : 'Pin Sidebar',
          onClick: () => { toggleSidebarPinned(); closeContextMenu(); },
        },
      ];
    }

    if (isSystemMenu) {
      const id = menu.entityId;
      return [
        {
          icon: <ExternalLink strokeWidth={2} className="w-4 h-4" />,
          label: 'Open in new tab',
          onClick: () => { if (id) addTab(id); closeContextMenu(); },
        }
      ];
    }

    // Standard entity menu
    const isFavorite = favoriteIds.includes(entity!.id);
    const isRootFolder = entity!.type === 'folder' && !entity!.parentId;
    const isCollapsed = collapsedIds.includes(entity!.id);
    const isCollapsible = entity!.type === 'folder' && entities.some(e => e.parentId === entity!.id);

    const handleCopyPath = () => {
      void copyEntityPath(
        { id: entity!.id, title: entity!.title, parentId: entity!.parentId, filePath: entity!.filePath },
        entities,
      );
      closeContextMenu();
    };

    const items: MenuItem[] = ([
      {
        icon: isCollapsible ? (isCollapsed ? <ChevronRight strokeWidth={2} className="w-4 h-4" /> : <ChevronDown strokeWidth={2} className="w-4 h-4" />) : <Star strokeWidth={2} className={`w-4 h-4 ${isFavorite ? 'text-accent' : ''}`} />,
        label: isCollapsible ? (isCollapsed ? 'Unfold' : 'Fold') : (isFavorite ? 'Unpin' : 'Pin to sidebar'),
        kbd: 'P',
        onClick: () => { 
          if (isCollapsible) toggleCollapsed(entity!.id);
          else toggleFavorite(entity!.id);
          closeContextMenu(); 
        },
      },
      {
        icon: <Edit2 strokeWidth={2} className="w-4 h-4" />,
        label: 'Rename',
        kbd: 'R',
        onClick: () => { setEditingEntityId(entity!.id, menu.source); closeContextMenu(); },
      },
    ] as MenuItem[]).filter(item => !item.hidden);

    // Note opened from a tab (incl. split layout): the note's own actions live here —
    // reading mode and export (with its format submenu).
    if (entity!.type === 'note' && menu.source === 'tab') {
      const md = entity!.markdown ?? '';
      const noteRead = !!readModeStates[entity!.id];
      items.unshift(
        {
          icon: noteRead ? <BookOpen strokeWidth={2} className="w-4 h-4" /> : <Pencil strokeWidth={2} className="w-4 h-4" />,
          label: 'Reading mode',
          selected: noteRead,
          onClick: () => setReadMode(entity!.id, !noteRead),
        },
        {
          icon: <Download strokeWidth={2} className="w-4 h-4" />,
          label: 'Export',
          children: [
            { label: 'Markdown', icon: <FileCode strokeWidth={2} className="w-4 h-4" />, onClick: () => exportNoteMarkdown(entity!.title, md) },
            { label: 'Plain text', icon: <FileText strokeWidth={2} className="w-4 h-4" />, onClick: () => exportNoteText(entity!.title, md) },
            { label: 'HTML', icon: <Globe strokeWidth={2} className="w-4 h-4" />, onClick: () => exportNoteHtml(entity!.title, md) },
            { label: 'JSON', icon: <FileJson strokeWidth={2} className="w-4 h-4" />, onClick: () => exportNoteJson(entity!.title, md) },
            {
              label: 'PDF',
              icon: <Download strokeWidth={2} className="w-4 h-4" />,
              onClick: () =>
                openModal({ kind: 'pdfExport', entityId: entity!.id, entityTitle: entity!.title, blocks: noteBlocksFromMarkdown(md) }),
            },
          ],
        },
      );
    }

    if (isRootFolder) {
      items.push({
        icon: <Palette strokeWidth={2} className="w-4 h-4" />,
        label: 'Change icon',
        keepOpen: true,
        onClick: () => { setPickerEntityId(entity!.id); },
      });
      const hiddenInTasks = hiddenTaskFilterFolderIds.includes(entity!.id);
      items.push({
        icon: hiddenInTasks ? <Eye strokeWidth={2} className="w-4 h-4" /> : <EyeOff strokeWidth={2} className="w-4 h-4" />,
        label: hiddenInTasks ? 'Show in task filters' : 'Hide in task filters',
        onClick: () => { toggleTaskFilterFolderHidden(entity!.id); closeContextMenu(); },
      });
    }

    items.push({ isDivider: true });
    
    items.push(
      {
        icon: <Link2 strokeWidth={2} className="w-4 h-4" />,
        label: 'Copy path',
        kbd: 'C',
        onClick: handleCopyPath,
      },
      {
        icon: <Copy strokeWidth={2} className="w-4 h-4" />,
        label: 'Duplicate',
        onClick: () => { duplicateEntity(entity!.id); closeContextMenu(); },
      },
    );

    if (menu.source !== 'tab') {
      items.push({
        icon: <ExternalLink strokeWidth={2} className="w-4 h-4" />,
        label: 'Open in new tab',
        onClick: () => { addTab(entity!.id); closeContextMenu(); },
      });
    }

    if (menu.source !== 'tab' && activeEntityId && activeEntityId !== entity!.id && entity!.type !== 'folder') {
      items.push({
        icon: <Columns2 strokeWidth={2} className="w-4 h-4" />,
        label: 'Split page',
        onClick: () => {
          const nextTabs = [...useStore.getState().openTabIds];
          if (!nextTabs.includes(activeEntityId!)) nextTabs.push(activeEntityId!);
          if (!nextTabs.includes(entity!.id)) nextTabs.push(entity!.id);
          
          useStore.setState({
            splitViewActive: true,
            splitViewLeftId: activeEntityId,
            splitViewRightId: entity!.id,
            splitViewPinned: false,
            splitViewPosition: 50,
            openTabIds: nextTabs,
            activeEntityId: activeEntityId,
            activeTabId: activeEntityId,
            selectedSidebarIds: [],
          });
          closeContextMenu();
        }
      });
    }

    items.push({ isDivider: true });
    items.push({
      icon: <Trash2 strokeWidth={2} className="w-4 h-4" />,
      label: 'Delete',
      kbd: 'Backspace',
      onClick: () => { requestDelete({ entityId: entity!.id }); closeContextMenu(); },
      danger: true,
    });

    // Show "Delete All" when multiple sidebar items are selected
    if (selectedSidebarIds.length > 1) {
      items.push({
        icon: <Trash2 strokeWidth={2} className="w-4 h-4" />,
        label: `Delete All (${selectedSidebarIds.length})`,
        onClick: () => {
          requestDelete({ entityIds: [...selectedSidebarIds] });
          closeContextMenu();
        },
        danger: true,
      });
    }

    return items;
  };

  return (
    <>
      {!showIconPicker && (
        <div
          ref={ref}
          role="menu"
          data-popup-state={adjustedPos.x === 0 && adjustedPos.y === 0 ? undefined : presence.state}
          className={cn(
            "fixed z-[300] flowr-menu min-w-[180px]",
            adjustedPos.x === 0 && "opacity-0"
          )}
          style={{ 
            left: adjustedPos.x, 
            top: adjustedPos.y,
            // We set this CSS variable so children can position themselves relative to the menu width
            '--menu-width': 'var(--menu-width, 180px)'
          } as React.CSSProperties}
          onMouseEnter={(e) => {
            const rect = e.currentTarget.getBoundingClientRect();
            e.currentTarget.style.setProperty('--menu-width', `${rect.width}px`);
          }}
        >
          <MenuItemsList
            items={getItems()}
            closeMenu={closeContextMenu}
          />
          <MenuShortcutKeys items={getItems()} closeMenu={closeContextMenu} />

          {/* Vault options popover */}
          {vaultOptionsPath && typeof document !== 'undefined' && createPortal(
            <div
              data-vault-options
              className="fixed z-[320] flowr-menu min-w-[160px]"
              data-popup-state="open"
              style={{ left: vaultOptionsPos.x, top: vaultOptionsPos.y }}
              onClick={(e) => e.stopPropagation()}
              onMouseEnter={keepVaultOptions}
              onMouseLeave={leaveVaultChip}
            >
              {(() => {
                const v = (vaultList ?? []).find((x) => x.path === vaultOptionsPath);
                if (!v) return null;
                const busy = vaultActionBusy === v.path;
                if (vaultDeleteConfirm === v.path) {
                  return (
                    <div className="w-[220px] p-2">
                      <div className="px-1 pb-2 text-[12.5px] leading-[1.5] text-[var(--bone-90)]">
                        Delete <span className="font-medium">{v.name}</span> and all its files? The folder moves to the Recycle Bin / Trash, where you can restore it.
                      </div>
                      <div className="flex items-center gap-1.5 px-1">
                        <button
                          onClick={() => {
                            setVaultActionBusy(v.path);
                            void vaultClient
                              .deleteVault(v.path)
                              .then((res) => {
                                setVaultList(res.vaults);
                                setVaultDeleteConfirm(null);
                                setVaultOptionsPath(null);
                                closeContextMenu();
                              })
                              .catch(() => setVaultDeleteConfirm(null))
                              .finally(() => setVaultActionBusy(null));
                          }}
                          disabled={busy}
                          className="flowr-menu-item-danger flex-1 justify-center rounded-[7px]"
                        >
                          <Trash2 strokeWidth={2} className="w-4 h-4 shrink-0" />
                          <span>{busy ? 'Deleting…' : 'Delete vault'}</span>
                        </button>
                        <button
                          onClick={() => setVaultDeleteConfirm(null)}
                          disabled={busy}
                          className="flowr-menu-item flex-1 justify-center rounded-[7px]"
                        >
                          <span>Cancel</span>
                        </button>
                      </div>
                    </div>
                  );
                }
                return (
                  <>
                    <button
                      onClick={() => {
                        setVaultOptionsPath(null);
                        closeContextMenu();
                        if (v.isDefault) return;
                        void vaultClient
                          .setDefaultVault(v.path)
                          .then((res) => setVaultList(res.vaults))
                          .catch(() => {});
                      }}
                      disabled={v.isDefault}
                      className={cn(
                        "flowr-menu-item",
                        v.isDefault && "opacity-50 cursor-default",
                      )}
                    >
                      <Star strokeWidth={2} className={cn("w-4 h-4 shrink-0", v.isDefault && "text-accent")} />
                      <span>{v.isDefault ? 'Default vault' : 'Set as default'}</span>
                    </button>
                    <button
                      onClick={() => {
                        if (v.active || busy) return;
                        setVaultActionBusy(v.path);
                        void vaultClient
                          .removeVault(v.path)
                          .then((res) => {
                            setVaultList(res.vaults);
                            setVaultOptionsPath(null);
                          })
                          .catch(() => {})
                          .finally(() => setVaultActionBusy(null));
                      }}
                      disabled={v.active || busy}
                      className={cn("flowr-menu-item", v.active && "opacity-40 cursor-default")}
                      title={v.active ? "Switch to another vault before removing this one" : undefined}
                    >
                      <Minus strokeWidth={2} className="w-4 h-4 shrink-0" />
                      <span>Remove from list</span>
                    </button>
                    <button
                      onClick={() => {
                        if (v.active || busy) return;
                        setVaultDeleteConfirm(v.path);
                      }}
                      disabled={v.active || busy}
                      className={cn("flowr-menu-item-danger", v.active && "opacity-40 cursor-default")}
                      title={v.active ? "Switch to another vault before deleting this one" : undefined}
                    >
                      <Trash2 strokeWidth={2} className="w-4 h-4 shrink-0" />
                      <span>Delete vault…</span>
                    </button>
                  </>
                );
              })()}
            </div>,
            document.body,
          )}
        </div>
      )}

      {showIconPicker && (
        <IconPicker
          entityId={entity?.id || ''}
          anchorRect={{ x: adjustedPos.x, y: adjustedPos.y, width: 180, height: 0 }}
          onClose={() => {
            setPickerEntityId(null);
            closeContextMenu();
          }}
        />
      )}
    </>
  );
}
