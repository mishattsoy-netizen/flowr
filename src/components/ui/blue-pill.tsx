"use client";

import * as React from "react";
import { cn } from "@/lib/utils";

export interface BluePillProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  selected?: boolean;
}

/**
 * Choice pill used for model lists, filters and similar pick-one/many rows.
 * Selected: full blue outline + soft blue fill + white text.
 * Unselected: quiet outline; on hover a very low-opacity neutral fill plus a
 * slightly brighter border and text (never stroke-only hover).
 */
export function BluePill({ selected = false, className, type = "button", ...props }: BluePillProps) {
  return (
    <button
      type={type}
      aria-pressed={selected}
      className={cn(
        "inline-flex h-7 max-w-full items-center gap-1.5 rounded-full border px-3 text-[12px] leading-none transition-colors duration-150 ease-out",
        "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--brand-blue)] disabled:pointer-events-none",
        selected
          ? "border-[var(--brand-blue)] bg-[color-mix(in_srgb,var(--brand-blue)_20%,transparent)] text-white shadow-[inset_0_0_0_0.5px_var(--brand-blue)]"
          : "border-[var(--bone-12)] bg-transparent text-[var(--bone-60)] hover:border-[var(--bone-30)] hover:bg-[var(--hover-bg)] hover:text-[var(--bone-100)]",
        className,
      )}
      {...props}
    />
  );
}
