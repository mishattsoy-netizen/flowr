"use client";

import * as React from "react";
import { ChevronDown } from "lucide-react";
import { cn } from "@/lib/utils";

/**
 * Settings kit — small, consistent primitives every Settings page is built from.
 * Look: uppercase section labels, rounded-16 cards with hairline-separated rows,
 * title + muted description left, one control right. Switches, sliders, selects
 * and segmented pills feel native instead of raw form fields.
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
  return <p className="px-1 text-[12px] leading-relaxed text-[var(--bone-35)]">{children}</p>;
}

/* ------------------------------------------------------------------ sections */

export function SettingsSection({
  label,
  tone = "default",
  action,
  children,
}: {
  label?: string;
  tone?: "default" | "danger";
  action?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <section>
      {label ? (
        <div className="mb-2 flex items-center justify-between px-1">
          <div
            className={cn(
              "text-[11.5px] font-medium uppercase tracking-[0.09em]",
              tone === "danger" ? "text-[#d07a70]" : "text-[var(--bone-60)]",
            )}
          >
            {label}
          </div>
          {action}
        </div>
      ) : null}
      <div
        className={cn(
          "overflow-hidden rounded-[16px] border bg-[var(--bone-2)]",
          tone === "danger" ? "border-[color-mix(in_srgb,#c2493f_35%,transparent)]" : "border-[var(--bone-10)]",
        )}
      >
        <div className="divide-y divide-[var(--bone-6)]">{children}</div>
      </div>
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
    <div className={cn("flex items-center justify-between gap-6 px-4 py-3.5", className)}>
      <div className="min-w-0 flex-1">
        <div className="text-[14px] leading-snug text-[var(--bone-100)]">{title}</div>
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
      className={cn(
        "relative inline-flex h-[22px] w-[38px] shrink-0 items-center rounded-full border",
        TRANSITION,
        checked ? "border-[var(--brand-blue)] bg-[var(--brand-blue)]" : "border-[var(--bone-12)] bg-[var(--bone-6)]",
      )}
    >
      <span
        className={cn(
          "absolute left-[2px] h-[16px] w-[16px] rounded-full shadow-[0_1px_2px_rgba(0,0,0,0.35)]",
          TRANSITION,
          checked ? "translate-x-[16px] bg-white" : "translate-x-0 bg-[var(--bone-70)]",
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
        "flex select-none items-center justify-between gap-6 px-4 py-3.5",
        disabled ? "opacity-45" : "cursor-pointer hover:bg-[var(--bone-3)]",
        FOCUS_RING,
        TRANSITION,
        className,
      )}
    >
      <div className="min-w-0 flex-1">
        <div className="text-[14px] leading-snug text-[var(--bone-100)]">{title}</div>
        {description ? <div className="mt-0.5 text-[12.5px] leading-[1.5] text-[var(--bone-60)]">{description}</div> : null}
      </div>
      <Switch checked={checked} />
    </div>
  );
}

export function Segmented<T extends string>({
  options,
  value,
  onChange,
  ariaLabel,
  className,
}: {
  options: Array<{ value: T; label: React.ReactNode; disabled?: boolean }>;
  value: T;
  onChange: (v: T) => void;
  ariaLabel?: string;
  className?: string;
}) {
  return (
    <div
      role="group"
      aria-label={ariaLabel}
      className={cn("inline-flex items-center gap-0.5 rounded-full border border-[var(--bone-10)] bg-[var(--bone-3)] p-[3px]", className)}
    >
      {options.map((o) => {
        const active = o.value === value;
        return (
          <button
            key={o.value}
            type="button"
            disabled={o.disabled}
            aria-pressed={active}
            onClick={() => onChange(o.value)}
            className={cn(
              "h-[28px] whitespace-nowrap rounded-full border px-3 text-[12.5px] leading-none",
              TRANSITION,
              FOCUS_RING,
              "disabled:pointer-events-none disabled:opacity-40",
              active
                ? "border-[var(--brand-blue)] bg-[color-mix(in_srgb,var(--brand-blue)_22%,transparent)] font-medium text-white shadow-[inset_0_0_0_0.5px_var(--brand-blue)]"
                : "border-transparent text-[var(--bone-60)] hover:bg-[var(--bone-6)] hover:text-[var(--bone-100)]",
            )}
          >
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

export function Select({
  value,
  onChange,
  options,
  ariaLabel,
  className,
  disabled,
}: {
  value: string;
  onChange: (v: string) => void;
  options: Array<{ value: string; label: string; disabled?: boolean }>;
  ariaLabel?: string;
  className?: string;
  disabled?: boolean;
}) {
  return (
    <div className={cn("relative inline-flex", className)}>
      <select
        aria-label={ariaLabel}
        value={value}
        disabled={disabled}
        onChange={(e) => onChange(e.target.value)}
        className={cn(
          "h-9 w-full cursor-pointer appearance-none rounded-[10px] border border-[var(--bone-12)] bg-[var(--bone-3)] pl-3 pr-8 text-[13px] text-[var(--bone-100)] outline-none",
          TRANSITION,
          "hover:border-[var(--bone-30)] focus:border-[var(--brand-blue)] focus:ring-1 focus:ring-[var(--brand-blue)]",
          "disabled:pointer-events-none disabled:opacity-40",
        )}
      >
        {options.map((o) => (
          <option key={o.value} value={o.value} disabled={o.disabled} className="bg-[#1f1f1e] text-[#eeeee8]">
            {o.label}
          </option>
        ))}
      </select>
      <ChevronDown
        aria-hidden="true"
        className="pointer-events-none absolute right-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--bone-60)]"
        strokeWidth={1.75}
      />
    </div>
  );
}

export const inputClass = cn(
  "h-9 min-w-0 rounded-[10px] border border-[var(--bone-12)] bg-[var(--bone-3)] px-3 text-[13.5px] text-[var(--bone-100)] outline-none placeholder:text-[var(--bone-35)]",
  TRANSITION,
  "hover:border-[var(--bone-30)] focus:border-[var(--brand-blue)] focus:ring-1 focus:ring-[var(--brand-blue)]",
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
        "w-full resize-y rounded-[12px] border border-[var(--bone-12)] bg-[var(--bone-3)] px-3.5 py-2.5 text-[13.5px] leading-[1.6] text-[var(--bone-100)] outline-none placeholder:text-[var(--bone-35)]",
        TRANSITION,
        "hover:border-[var(--bone-30)] focus:border-[var(--brand-blue)] focus:ring-1 focus:ring-[var(--brand-blue)]",
        "disabled:pointer-events-none disabled:opacity-40",
        className,
      )}
    />
  );
}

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
        "inline-flex h-9 shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-[10px] px-3.5 text-[13px] font-semibold leading-none",
        TRANSITION,
        FOCUS_RING,
        "disabled:pointer-events-none disabled:opacity-40",
        variant === "secondary" &&
          "border border-[var(--bone-15)] bg-[var(--bone-5)] text-[var(--bone-100)] hover:border-[var(--bone-30)] hover:bg-[var(--bone-10)]",
        variant === "primary" &&
          "bg-[var(--brand-blue)] text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.18)] hover:brightness-110",
        variant === "ghost" && "text-[var(--bone-60)] hover:bg-[var(--bone-6)] hover:text-[var(--bone-100)]",
        variant === "danger" && "bg-[#c2493f] text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.16)] hover:bg-[#cc554b]",
        className,
      )}
      {...props}
    />
  );
}

export function Kbd({ children }: { children: React.ReactNode }) {
  return (
    <kbd className="inline-flex h-[24px] min-w-[24px] items-center justify-center rounded-[7px] border border-[var(--bone-12)] bg-[var(--bone-5)] px-1.5 font-mono text-[11px] font-medium leading-none text-[var(--bone-90)] shadow-[inset_0_-1px_0_var(--bone-6)]">
      {children}
    </kbd>
  );
}
