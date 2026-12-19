"use client";

import * as React from "react";
import { Search } from "lucide-react";
import { cn } from "@/lib/utils";

/**
 * Shared search field — one look everywhere (Dashboard header, Plugins page):
 * card-like stroke, quiet fill, icon on the left, medium value text.
 */

export const SEARCH_FIELD_CLASS =
  "h-9 w-full rounded-[8px] border border-[var(--bone-10)] bg-[var(--bone-2)] pl-9 pr-3 text-left text-[13px] font-medium text-[var(--bone-100)] outline-none transition-colors duration-150 ease-out placeholder:font-normal placeholder:text-[var(--bone-35)] hover:border-[var(--bone-15)] hover:bg-[var(--bone-3)] focus:border-[var(--brand-blue)] focus:ring-1 focus:ring-[var(--brand-blue)]";

function SearchIcon() {
  return (
    <Search
      aria-hidden="true"
      className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--bone-35)]"
      strokeWidth={2}
    />
  );
}

export function SearchField({
  className,
  inputClassName,
  ...props
}: React.InputHTMLAttributes<HTMLInputElement> & { inputClassName?: string }) {
  return (
    <div className={cn("relative", className)}>
      <SearchIcon />
      <input type="search" spellCheck={false} autoComplete="off" {...props} className={cn(SEARCH_FIELD_CLASS, inputClassName)} />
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
      <SearchIcon />
      <button type="button" {...props} className={cn(SEARCH_FIELD_CLASS, "flex items-center")}>
        {children}
      </button>
    </div>
  );
}
