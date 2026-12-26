"use client";

import * as React from "react";
import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";

import { ScrollFade } from "@/components/ui/ScrollFade";
import { usePopupLayer, usePresenceValue } from "@/components/ui/menu";
import { Check, ChevronRight, MoreVertical } from "lucide-react";
import { cn } from "@/lib/utils";

/**
 * Settings kit — small, consistent primitives every Settings page is built from.
 *
 * Radius system (concentric nesting: outer = inner + padding):
 *   - section cards ........ 16px  (rows padded px-4)
 *   - nested boxes ......... 12px  (padding 4–6px around 8px controls → 8 + 4 = 12)
 *   - controls ............. 8px   (buttons, inputs, selects, steppers, keycaps)
 *   - segmented slider ..... 8px track / 6px pill (pill sits 2px inside the track)
 * Controls are fill-only (no strokes); strokes belong to cards and round pills.
 */

export const FOCUS_RING =
  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--brand-blue)] focus-visible:ring-offset-0";
export const TRANSITION =
  "transition-[background-color,border-color,color,filter,box-shadow,opacity] duration-150 ease-out";

/* ---------------------------------------------------------------- page shell */

export function SettingsPage({
  title,
  lead,
  actions,
  children,
}: {
  title: string;
  lead?: React.ReactNode;
  actions?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <div className="mx-auto w-full max-w-[680px]">
      <header className="mb-7 flex items-start justify-between gap-4">
        <div className="min-w-0">
          <h2 className="font-display text-[26px] leading-[1.15] tracking-[-0.01em] text-[var(--bone-100)]">{title}</h2>
          {lead ? <p className="mt-2 max-w-[560px] text-[13.5px] leading-[1.6] text-[var(--bone-60)]">{lead}</p> : null}
        </div>
        {actions ? <div className="shrink-0 pt-1.5">{actions}</div> : null}
      </header>
      <div className="space-y-7 pb-2">{children}</div>
    </div>
  );
}

export function SettingsNote({ children }: { children: React.ReactNode }) {
  return <p className="px-4 text-[12px] leading-relaxed text-[var(--bone-35)]">{children}</p>;
}

/* ------------------------------------------------------------------ sections */

export function SettingsSection({
  label,
  description,
  tone = "default",
  action,
  collapsible = false,
  defaultOpen = true,
  summary,
  children,
}: {
  label?: string;
  /** small dimmed line under the section header, aligned with the header */
  description?: React.ReactNode;
  tone?: "default" | "danger";
  action?: React.ReactNode;
  /** Render the header as a disclosure; the card body collapses (grid-rows, never height). */
  collapsible?: boolean;
  defaultOpen?: boolean;
  /** Short status shown on the right of the header while collapsed (e.g. "2 overrides"). */
  summary?: React.ReactNode;
  children: React.ReactNode;
}) {
  const [open, setOpen] = React.useState(collapsible ? defaultOpen : true);
  const expanded = !collapsible || open;
  const card = (
    <div
      className={cn(
        "overflow-hidden rounded-[16px] border bg-[var(--bone-2)]",
        tone === "danger" ? "border-[var(--tone-red-border)]" : "border-[var(--bone-10)]",
      )}
    >
      <div>{children}</div>
    </div>
  );
  return (
    <section>
      {label ? (
        collapsible ? (
          <div className="mb-2 flex items-center justify-between gap-3 px-4">
            <button
              type="button"
              aria-expanded={expanded}
              onClick={() => setOpen((v) => !v)}
              className="inline-flex min-w-0 items-center gap-1.5 rounded-[6px] text-left text-[15px] font-semibold leading-snug tracking-[-0.005em] text-[var(--bone-90)] hover:text-[var(--bone-100)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--brand-blue)]"
            >
              <span className="truncate">{label}</span>
              <ChevronRight
                className={cn(
                  "h-4 w-4 shrink-0 text-[var(--bone-35)] transition-transform duration-200 ease-out",
                  expanded && "rotate-90",
                )}
              />
            </button>
            {(summary || action) && !expanded ? (
              <div className="shrink-0 text-[12.5px] text-[var(--bone-35)]">{summary ?? action}</div>
            ) : action ? (
              <div className="shrink-0 text-[12.5px] text-[var(--bone-35)]">{action}</div>
            ) : null}
          </div>
        ) : (
          <div className="mb-2 flex items-baseline justify-between gap-3 px-4">
            <div
              className={cn(
                "text-[15px] font-semibold leading-snug tracking-[-0.005em]",
                tone === "danger" ? "text-[#CC3925]" : "text-[var(--bone-90)]",
              )}
            >
              {label}
            </div>
            {action ? <div className="shrink-0 text-[12.5px] text-[var(--bone-35)]">{action}</div> : null}
          </div>
        )
      ) : null}
      {collapsible ? (
        <div
          className={cn(
            "grid transition-[grid-template-rows,opacity] duration-200 ease-out",
            expanded ? "grid-rows-[1fr] opacity-100" : "grid-rows-[0fr] opacity-0",
          )}
        >
          <div className="overflow-hidden">
            {description ? <div className="mb-2.5 px-4 text-[12.5px] leading-[1.5] text-[var(--bone-60)]">{description}</div> : null}
            {card}
          </div>
        </div>
      ) : (
        <>
          {description ? <div className="mb-2.5 px-4 text-[12.5px] leading-[1.5] text-[var(--bone-60)]">{description}</div> : null}
          {card}
        </>
      )}
    </section>
  );
}

/* ---------------------------------------------------------------------- rows */

export function SettingsRow({
  title,
  description,
  control,
  children,
  className,
}: {
  title: React.ReactNode;
  description?: React.ReactNode;
  control?: React.ReactNode;
  children?: React.ReactNode;
  className?: string;
}) {
  return (
    <div className={cn("flex items-center justify-between gap-6 px-4 py-4", className)}>
      <div className="min-w-0 flex-1">
        <div className="text-[14px] font-medium leading-snug text-[var(--bone-100)]">{title}</div>
        {description ? <div className="mt-0.5 text-[12.5px] leading-[1.5] text-[var(--bone-60)]">{description}</div> : null}
      </div>
      {control ? <div className="flex shrink-0 items-center gap-2">{control}</div> : null}
      {children}
    </div>
  );
}

/* ------------------------------------------------------------------ controls */

/** Non-interactive switch visual (the row itself is the button). */
export function Switch({ checked }: { checked: boolean }) {
  return (
    <span
      aria-hidden="true"
      data-checked={checked}
      className={cn(
        "flowr-switch relative inline-flex h-[22px] w-[38px] shrink-0 items-center rounded-full",
        checked ? "bg-[var(--brand-blue)]" : "bg-[var(--bone-12)]",
      )}
    >
      <span
        className={cn(
          "flowr-switch-knob absolute left-[3px] h-[16px] w-[16px] rounded-full shadow-[0_1px_2px_rgba(0,0,0,0.35)]",
          checked ? "bg-white" : "bg-[var(--bone-70)]",
        )}
      />
    </span>
  );
}

/** Row that is itself the toggle: title + description left, switch right. */
export function SettingsToggleRow({
  title,
  description,
  checked,
  onChange,
  disabled,
  className,
}: {
  title: React.ReactNode;
  description?: React.ReactNode;
  checked: boolean;
  onChange: (v: boolean) => void;
  disabled?: boolean;
  className?: string;
}) {
  return (
    <div
      role="switch"
      aria-checked={checked}
      aria-label={typeof title === "string" ? title : undefined}
      tabIndex={disabled ? -1 : 0}
      onClick={disabled ? undefined : () => onChange(!checked)}
      onKeyDown={
        disabled
          ? undefined
          : (e) => {
              if (e.key === "Enter" || e.key === " ") {
                e.preventDefault();
                onChange(!checked);
              }
            }
      }
      className={cn(
        "flex select-none items-center justify-between gap-6 px-4 py-4",
        disabled ? "opacity-45" : "cursor-pointer hover:bg-[var(--bone-3)]",
        FOCUS_RING,
        TRANSITION,
        className,
      )}
    >
      <div className="min-w-0 flex-1">
        <div className="text-[14px] font-medium leading-snug text-[var(--bone-100)]">{title}</div>
        {description ? <div className="mt-0.5 text-[12.5px] leading-[1.5] text-[var(--bone-60)]">{description}</div> : null}
      </div>
      <Switch checked={checked} />
    </div>
  );
}

/**
 * Mono sliding-pill segmented control — same look as the Home / Tasks / Chat
 * switch in the sidebar: quiet track, no strokes, the selected pill glides.
 */
export function Segmented<T extends string>({
  options,
  value,
  onChange,
  ariaLabel,
  className,
  fit = false,
}: {
  options: Array<{ value: T; label: React.ReactNode; icon?: React.ReactNode; color?: string; disabled?: boolean }>;
  value: T;
  onChange: (v: T) => void;
  ariaLabel?: string;
  className?: string;
  /** Auto-width tabs sized to their labels (instead of equal-width columns); the active pill is measured. */
  fit?: boolean;
}) {
  const count = Math.max(1, options.length);
  const index = Math.max(0, options.findIndex((o) => o.value === value));
  const activeOption = options.find((o) => o.value === value);
  const groupRef = useRef<HTMLDivElement | null>(null);
  const btnRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const [pill, setPill] = useState<{ left: number; width: number } | null>(null);
  const measure = useCallback(() => {
    if (!fit) return;
    const g = groupRef.current;
    const b = btnRefs.current[index];
    if (!g || !b) return;
    const gr = g.getBoundingClientRect();
    const br = b.getBoundingClientRect();
    if (br.width > 0) setPill({ left: br.left - gr.left, width: br.width });
  }, [fit, index]);
  useEffect(() => {
    if (!fit) return;
    measure();
    const g = groupRef.current;
    const ro = typeof ResizeObserver !== "undefined" ? new ResizeObserver(() => measure()) : null;
    if (g && ro) ro.observe(g);
    window.addEventListener("resize", measure);
    return () => {
      ro?.disconnect();
      window.removeEventListener("resize", measure);
    };
  }, [fit, measure, options]);
  return (
    <div
      ref={groupRef}
      role="group"
      aria-label={ariaLabel}
      className={cn(
        "relative rounded-[8px] bg-[var(--bone-6)] p-[2px]",
        fit ? "inline-flex items-center" : "inline-grid auto-cols-fr grid-flow-col",
        className,
      )}
    >
      <span
        aria-hidden="true"
        className="absolute bottom-[2px] top-[2px] rounded-[6px] bg-[var(--slider-pill)] transition-[left,width,background-color] duration-200 ease-out"
        style={
          fit
            ? {
                ...(pill ? { width: pill.width, left: pill.left } : { opacity: 0, width: 0, left: 2 }),
                ...(activeOption?.color
                  ? { backgroundColor: `color-mix(in srgb, ${activeOption.color} 22%, var(--tone-base))` }
                  : {}),
              }
            : {
                width: `calc((100% - 4px) / ${count})`,
                left: `calc(2px + ${index} * (100% - 4px) / ${count})`,
                ...(activeOption?.color
                  ? { backgroundColor: `color-mix(in srgb, ${activeOption.color} 22%, var(--tone-base))` }
                  : {}),
              }
        }
      />
      {options.map((o, i) => {
        const active = o.value === value;
        return (
          <button
            key={o.value}
            ref={(el) => {
              btnRefs.current[i] = el;
            }}
            type="button"
            disabled={o.disabled}
            aria-pressed={active}
            onClick={() => onChange(o.value)}
            style={active && o.color ? { color: o.color } : undefined}
            className={cn(
              "relative z-10 flex h-[28px] items-center justify-center gap-1.5 whitespace-nowrap rounded-[6px] text-[12.5px] leading-none tracking-wide",
              fit ? "px-2.5" : "px-3",
              TRANSITION,
              FOCUS_RING,
              "disabled:pointer-events-none disabled:opacity-40",
              "font-medium",
              active ? "text-[var(--bone-100)]" : "text-[var(--bone-60)] hover:text-[var(--bone-100)]",
            )}
          >
            {o.icon ? (
              <span className={cn("flex shrink-0 items-center", !active && "opacity-70")}>{o.icon}</span>
            ) : o.color ? (
              <span
                aria-hidden="true"
                className="h-1.5 w-1.5 shrink-0 rounded-full"
                style={{ backgroundColor: o.color, opacity: active ? 1 : 0.65 }}
              />
            ) : null}
            {o.label}
          </button>
        );
      })}
    </div>
  );
}

export function Slider({
  value,
  min,
  max,
  step = 1,
  onChange,
  labels,
  valueText,
  ariaLabel,
  disabled,
  className,
}: {
  value: number;
  min: number;
  max: number;
  step?: number;
  onChange: (v: number) => void;
  labels?: string[];
  valueText?: string;
  ariaLabel?: string;
  disabled?: boolean;
  className?: string;
}) {
  const pct = max === min ? 0 : ((value - min) / (max - min)) * 100;
  return (
    <div className={cn("w-[240px] max-w-full", disabled && "opacity-45", className)}>
      <div className="flex items-center gap-3">
        <input
          type="range"
          aria-label={ariaLabel}
          min={min}
          max={max}
          step={step}
          value={value}
          disabled={disabled}
          onChange={(e) => onChange(Number(e.target.value))}
          className="flowr-slider h-1.5 min-w-0 flex-1 cursor-pointer appearance-none rounded-full"
          style={{ background: `linear-gradient(to right, var(--brand-blue) ${pct}%, var(--bone-12) ${pct}%)` }}
        />
        {valueText ? (
          <span className="w-[46px] shrink-0 text-right text-[12.5px] tabular-nums leading-none text-[var(--bone-60)]">{valueText}</span>
        ) : null}
      </div>
      {labels && labels.length > 0 ? (
        <div className="mt-2 flex justify-between gap-2 text-[11px] leading-none text-[var(--bone-35)]">
          {labels.map((l) => (
            <span key={l}>{l}</span>
          ))}
        </div>
      ) : null}
    </div>
  );
}

/* -------------------------------------------------------- portal menus/select */

interface FloatingMenuPos {
  left: number;
  top: number;
  width: number;
  maxHeight: number;
  /** True when the menu flipped above the trigger (opens upward, left-aligned). */
  up?: boolean;
}

/** Closes a portal menu on outside click, scroll, resize. */
function useFloatingDismiss(
  open: boolean,
  close: () => void,
  anchorRef: React.RefObject<HTMLElement | null>,
  menuRef: React.RefObject<HTMLElement | null>,
) {
  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      const t = e.target as Node;
      if (anchorRef.current?.contains(t) || menuRef.current?.contains(t)) return;
      close();
    };
    const onScroll = (e: Event) => {
      const t = e.target as Node | null;
      if (t && menuRef.current && menuRef.current.contains(t)) return;
      close();
    };
    window.addEventListener("mousedown", onDown, true);
    window.addEventListener("scroll", onScroll, true);
    window.addEventListener("resize", close);
    return () => {
      window.removeEventListener("mousedown", onDown, true);
      window.removeEventListener("scroll", onScroll, true);
      window.removeEventListener("resize", close);
    };
  }, [open, close, anchorRef, menuRef]);
}

/** Escape closes the floating layer only (never the Settings window). */
function useEscapeClose(open: boolean, close: () => void) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.preventDefault();
      e.stopPropagation();
      e.stopImmediatePropagation();
      close();
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [open, close]);
}

export interface SelectOption {
  value: string;
  label: string;
  disabled?: boolean;
  /** Render as a non-selectable small group header above the following options. */
  header?: boolean;
}

/**
 * Fill-only dropdown whose menu is rendered in a portal. The outer card clips
 * the scrollbar to the rounded corners; the inner list scrolls on its own.
 */
export function Select({
  value,
  onChange,
  options,
  ariaLabel,
  className,
  disabled,
  tone = "default",
  placeholder,
}: {
  value: string;
  onChange: (v: string) => void;
  options: SelectOption[];
  ariaLabel?: string;
  className?: string;
  disabled?: boolean;
  /** Text shown when the current value is not among options (defaults to "Choose…"). */
  placeholder?: string;
  /** "raised" sits on a filled box (fallback rows) and uses a lighter fill */
  tone?: "default" | "raised";
}) {
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const [pos, setPos] = useState<FloatingMenuPos | null>(null);
  const btnRef = useRef<HTMLButtonElement | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);
  const selectable = (o?: SelectOption) => !!o && !o.disabled && !o.header;
  const selectedIndex = options.findIndex((o) => !o.header && o.value === value);
  const selected = selectedIndex >= 0 ? options[selectedIndex] : undefined;

  const close = useCallback(() => setOpen(false), []);
  useFloatingDismiss(open, close, btnRef, menuRef);
  useEscapeClose(open, close);
  const presence = usePresenceValue(open ? pos : null);
  const menuPos = presence.value;
  usePopupLayer(open, close);

  const openMenu = () => {
    if (disabled || !btnRef.current) return;
    const r = btnRef.current.getBoundingClientRect();
    const fullH = options.reduce((h, o) => h + (o.header ? 24 : 32), 0) + 8;
    const spaceBelow = window.innerHeight - r.bottom - 12;
    const spaceAbove = r.top - 12;
    const maxHeight = Math.max(96, Math.min(320, fullH, Math.max(spaceBelow, spaceAbove)));
    const height = Math.min(fullH, maxHeight);
    const up = spaceBelow < fullH && spaceAbove > spaceBelow;
    setPos({
      left: Math.max(8, Math.min(r.left, window.innerWidth - Math.max(r.width, 170) - 8)),
      width: Math.max(r.width, 170),
      top: up ? r.top - height - 4 : r.bottom + 4,
      maxHeight,
      up,
    });
    const firstSelectable = options.findIndex((o) => selectable(o));
    setActive(selectedIndex >= 0 && selectable(options[selectedIndex]) ? selectedIndex : Math.max(0, firstSelectable));
    setOpen(true);
  };

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "ArrowDown" || e.key === "ArrowUp") {
        e.preventDefault();
        e.stopPropagation();
        const dir = e.key === "ArrowDown" ? 1 : -1;
        setActive((i) => {
          let n = i;
          for (let k = 0; k < options.length; k++) {
            n = (n + dir + options.length) % options.length;
            if (selectable(options[n])) break;
          }
          return n;
        });
      } else if (e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        e.stopPropagation();
        const o = options[active];
        if (o && selectable(o)) {
          onChange(o.value);
          close();
        }
      } else if (e.key === "Tab") {
        close();
      }
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [open, active, options, onChange, close]);

  return (
    <div className={cn("inline-flex", className)}>
      <button
        ref={btnRef}
        type="button"
        disabled={disabled}
        aria-label={ariaLabel}
        aria-haspopup="listbox"
        aria-expanded={open}
        onClick={() => (open ? close() : openMenu())}
        className={cn(
          "flex h-9 w-full items-center justify-between gap-2 rounded-[8px] pl-3 pr-2.5 text-left text-[13px] font-medium text-[var(--bone-100)] outline-none",
          TRANSITION,
          FOCUS_RING,
          tone === "raised" ? "bg-[var(--bone-10)] hover:bg-[var(--bone-15)]" : "bg-[var(--bone-6)] hover:bg-[var(--bone-10)]",
          "disabled:pointer-events-none disabled:opacity-40",
          open && "ring-1 ring-[var(--brand-blue)]",
        )}
      >
        <span className="min-w-0 flex-1 truncate">{selected?.label ?? placeholder ?? "Choose…"}</span>
        <ChevronRight
          aria-hidden="true"
          className={cn("h-4 w-4 shrink-0 text-[var(--bone-60)] transition-transform duration-150", open && "rotate-90")}
          strokeWidth={2}
        />
      </button>
      {presence.mounted && menuPos
        ? createPortal(
            <div
              ref={menuRef}
              className="flowr-menu fixed z-[520] overflow-hidden"
              data-popup-state={presence.state}
              data-popup-motion={menuPos.up ? "up-left" : "down-left"}
              style={{ left: menuPos.left, top: menuPos.top, width: menuPos.width, maxHeight: menuPos.maxHeight }}
            >
              <ScrollFade role="listbox" aria-label={ariaLabel} className="flowr-menu-scroll max-h-[inherit] overflow-y-auto">
                {options.map((o, i) => {
                  if (o.header) {
                    return (
                      <div
                        key={`__header__${o.value}`}
                        role="presentation"
                        className="px-2.5 pb-1 pt-2 text-[11px] font-medium leading-none text-[var(--bone-60)] first:pt-1"
                      >
                        {o.label}
                      </div>
                    );
                  }
                  const isSel = o.value === value;
                  return (
                    <button
                      key={o.value}
                      type="button"
                      role="option"
                      aria-selected={isSel}
                      disabled={o.disabled}
                      onMouseEnter={() => setActive(i)}
                      onClick={() => {
                        onChange(o.value);
                        close();
                      }}
                      className={cn(
                        "flowr-menu-item justify-between disabled:pointer-events-none",
                        i === active && "bg-[var(--hover-bg)]",
                      )}
                    >
                      <span className="truncate">{o.label}</span>
                      {isSel ? <Check className="flowr-menu-check h-3.5 w-3.5 shrink-0" strokeWidth={2.2} /> : null}
                    </button>
                  );
                })}
              </ScrollFade>
            </div>,
            document.body,
          )
        : null}
    </div>
  );
}

export interface RowMenuItem {
  label: string;
  danger?: boolean;
  onSelect: () => void;
}

/** "…" overflow menu rendered in a portal (same shell as Select's menu). */
export function RowMenu({
  items,
  disabled,
  ariaLabel = "More options",
}: {
  items: RowMenuItem[];
  disabled?: boolean;
  ariaLabel?: string;
}) {
  const [open, setOpen] = useState(false);
  const [pos, setPos] = useState<FloatingMenuPos | null>(null);
  const btnRef = useRef<HTMLButtonElement | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);
  const close = useCallback(() => setOpen(false), []);
  useFloatingDismiss(open, close, btnRef, menuRef);
  useEscapeClose(open, close);
  const presence = usePresenceValue(open ? pos : null);
  const menuPos = presence.value;
  usePopupLayer(open, close);

  const toggle = () => {
    if (open) return close();
    if (!btnRef.current) return;
    const r = btnRef.current.getBoundingClientRect();
    const width = 184;
    setPos({
      left: Math.max(8, Math.min(r.right - width, window.innerWidth - width - 8)),
      top: r.bottom + 6,
      width,
      maxHeight: items.length * 32 + 8,
    });
    setOpen(true);
  };

  return (
    <div className="relative">
      <button
        ref={btnRef}
        type="button"
        aria-label={ariaLabel}
        aria-haspopup="menu"
        aria-expanded={open}
        disabled={disabled}
        onClick={toggle}
        className={cn(
          "flex h-8 w-8 items-center justify-center rounded-[8px] text-[var(--bone-60)]",
          TRANSITION,
          FOCUS_RING,
          "hover:bg-[var(--bone-10)] hover:text-[var(--bone-100)] disabled:pointer-events-none disabled:opacity-40",
          open && "bg-[var(--bone-10)] text-[var(--bone-100)]",
        )}
      >
        <MoreVertical className="h-4 w-4" strokeWidth={2} />
      </button>
      {presence.mounted && menuPos
        ? createPortal(
            <div
              ref={menuRef}
              className="flowr-menu fixed z-[520] overflow-hidden"
              data-popup-state={presence.state}
              data-popup-motion="down-right"
              style={{ left: menuPos.left, top: menuPos.top, width: menuPos.width, maxHeight: menuPos.maxHeight }}
            >
              <ScrollFade role="menu" className="flowr-menu-scroll max-h-[inherit] overflow-y-auto">
                {items.map((it) => (
                  <button
                    key={it.label}
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      close();
                      it.onSelect();
                    }}
                    className={cn(
                      it.danger ? "flowr-menu-item-danger" : "flowr-menu-item",
                    )}
                  >
                    {it.label}
                  </button>
                ))}
              </ScrollFade>
            </div>,
            document.body,
          )
        : null}
    </div>
  );
}

/* --------------------------------------------------------------------- text */

export const inputClass = cn(
  "h-9 min-w-0 rounded-[8px] bg-[var(--bone-6)] px-3 text-[13.5px] font-medium text-[var(--bone-100)] outline-none placeholder:font-normal placeholder:text-[var(--bone-35)]",
  TRANSITION,
  FOCUS_RING,
  "hover:bg-[var(--bone-10)] focus:bg-[var(--bone-6)] focus-visible:ring-1",
  "disabled:pointer-events-none disabled:opacity-40",
);

export function TextInput({ className, ...props }: React.InputHTMLAttributes<HTMLInputElement>) {
  return <input spellCheck={false} autoComplete="off" {...props} className={cn(inputClass, className)} />;
}

export function Textarea({ className, ...props }: React.TextareaHTMLAttributes<HTMLTextAreaElement>) {
  return (
    <textarea
      spellCheck={false}
      {...props}
      className={cn(
        "w-full resize-y rounded-[8px] bg-[var(--bone-6)] px-3.5 py-2.5 text-[13.5px] leading-[1.6] text-[var(--bone-100)] outline-none placeholder:text-[var(--bone-35)]",
        TRANSITION,
        FOCUS_RING,
        "hover:bg-[var(--bone-10)] focus:bg-[var(--bone-6)] focus-visible:ring-1",
        "disabled:pointer-events-none disabled:opacity-40",
        className,
      )}
    />
  );
}

/* ------------------------------------------------------------------ buttons */

export type SettingsButtonVariant = "primary" | "secondary" | "ghost" | "danger";

export function SettingsButton({
  variant = "secondary",
  className,
  type = "button",
  ...props
}: React.ButtonHTMLAttributes<HTMLButtonElement> & { variant?: SettingsButtonVariant }) {
  return (
    <button
      type={type}
      className={cn(
        "inline-flex h-9 shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-[8px] px-3.5 text-[13px] font-medium leading-none",
        "btn-press",
        TRANSITION,
        FOCUS_RING,
        "disabled:pointer-events-none disabled:opacity-40",
        variant === "secondary" && "bg-[var(--bone-10)] text-[var(--bone-100)] hover:bg-[var(--bone-15)]",
        variant === "primary" &&
          "btn-pop bg-[var(--brand-blue)] text-white hover:brightness-110",
        variant === "ghost" && "text-[var(--bone-60)] hover:bg-[var(--bone-10)] hover:text-[var(--bone-100)]",
        variant === "danger" && "btn-danger",
        className,
      )}
      {...props}
    />
  );
}

export function Kbd({ children }: { children: React.ReactNode }) {
  return (
    <kbd className="inline-flex h-[24px] min-w-[24px] items-center justify-center rounded-[6px] bg-[var(--bone-10)] px-1.5 font-mono text-[11px] font-medium leading-none text-[var(--bone-100)]">
      {children}
    </kbd>
  );
}