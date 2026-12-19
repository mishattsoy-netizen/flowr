"use client";

import * as React from "react";
import { Search } from "lucide-react";
import { cn } from "@/lib/utils";

/**
 * Shared search field — one look everywhere (Dashboard header, Plugins page):
 * card-like stroke, quiet fill, icon on the left, medium value text.
 * `size="sm"` (32px) matches the height of a Segmented filter so they sit on
 * the same row.
 */

const FIELD_BASE =
  "w-full rounded-[8px] border border-[var(--bone-10)] bg-[var(--bone-2)] text-left font-medium text-[var(--bone-100)] outline-none transition-colors duration-150 ease-out placeholder:font-normal placeholder:text-[var(--bone-35)] hover:border-[var(--bone-15)] hover:bg-[var(--bone-3)] focus:border-[var(--brand-blue)] focus:ring-1 focus:ring-[var(--brand-blue)]";

const FIELD_SIZES = {
  md: "h-9 pl-9 pr-3 text-[13px]",
  sm: "h-8 pl-8 pr-2.5 text-[12.5px]",
} as const;

export type SearchFieldSize = keyof typeof FIELD_SIZES;

export const SEARCH_FIELD_CLASS = cn(FIELD_BASE, FIELD_SIZES.md);

function SearchIcon({ size }: { size: SearchFieldSize }) {
  return (
    <Search
      aria-hidden="true"
      className={cn(
        "pointer-events-none absolute top-1/2 -translate-y-1/2 text-[var(--bone-35)]",
        size === "sm" ? "left-2.5 h-3.5 w-3.5" : "left-3 h-4 w-4",
      )}
      strokeWidth={2}
    />
  );
}

export function SearchField({
  className,
  size = "md",
  ...props
}: Omit<React.InputHTMLAttributes<HTMLInputElement>, "size"> & { size?: SearchFieldSize }) {
  return (
    <div className={cn("relative", className)}>
      <SearchIcon size={size} />
      <input
        type="search"
        spellCheck={false}
        autoComplete="off"
        {...props}
        className={cn(FIELD_BASE, FIELD_SIZES[size])}
      />
    </div>
  );
}

/** Same look, but a button (the Dashboard header opens the command palette). */
export function SearchFieldButton({
  className,
  children,
  ...props
}: React.ButtonHTMLAttributes<HTMLButtonElement>) {
  return (
    <div className={cn("relative", className)}>
      <SearchIcon size="md" />
      <button type="button" {...props} className={cn(FIELD_BASE, FIELD_SIZES.md, "flex items-center")}>
        {children}
      </button>
    </div>
  );
}
