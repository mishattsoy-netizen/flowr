"use client";

import * as React from "react";
import { useEffect } from "react";
import { cn } from "@/lib/utils";
import { Portal } from "@/components/layout/Portal";

/**
 * Flowr's standard popup look: dark rounded card, circular icon badge, serif
 * title, muted description and a row of large rounded action buttons.
 * Every new dialog should be built from this so the app feels consistent.
 */

export type PopupButtonVariant = "secondary" | "primary" | "danger";

export interface PopupButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: PopupButtonVariant;
}

export function PopupButton({ variant = "secondary", className, type = "button", ...props }: PopupButtonProps) {
  return (
    <button
      type={type}
      className={cn(
        "inline-flex h-10 flex-1 items-center justify-center gap-1.5 whitespace-nowrap rounded-[12px] px-4 text-[13.5px] font-medium leading-none transition-[background-color,border-color,color,filter,box-shadow,opacity] duration-150 ease-out",
        "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--bone-30)] disabled:pointer-events-none disabled:opacity-50",
        variant === "secondary" &&
          "border border-[var(--bone-15)] bg-[var(--bone-5)] text-[var(--bone-100)] hover:border-[var(--bone-30)] hover:bg-[var(--bone-10)]",
        variant === "primary" &&
          "btn-pop bg-[var(--brand-blue)] text-white hover:brightness-110",
        variant === "danger" &&
          "btn-danger",
        className,
      )}
      {...props}
    />
  );
}

export interface PopupProps {
  icon?: React.ReactNode;
  title: React.ReactNode;
  description?: React.ReactNode;
  /** small element on the right side of the header row (e.g. step dots) */
  headerRight?: React.ReactNode;
  /** danger icon badge uses the same 3D red effect as danger buttons */
  iconTone?: "default" | "danger";
  children?: React.ReactNode;
  /** action buttons; typically two <PopupButton>s that split the row evenly */
  actions?: React.ReactNode;
  onClose?: () => void;
  /** card max width in px (default 460) */
  width?: number;
  className?: string;
  bodyClassName?: string;
  /** backdrop click / Escape close the popup (default true when onClose is given) */
  dismissible?: boolean;
}

export function Popup({
  icon,
  title,
  description,
  headerRight,
  iconTone = "default",
  children,
  actions,
  onClose,
  width = 460,
  className,
  bodyClassName,
  dismissible = true,
}: PopupProps) {
  const titleId = React.useId();
  const canDismiss = dismissible && !!onClose;

  useEffect(() => {
    if (!canDismiss) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose?.();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [canDismiss, onClose]);

  return (
    <Portal>
      <div className="fixed inset-0 z-[400] flex items-center justify-center p-5">
        <div
          className="flowr-popup-backdrop absolute inset-0 bg-black/55 backdrop-blur-[3px]"
          onClick={canDismiss ? onClose : undefined}
        />
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby={titleId}
          className={cn(
            "flowr-popup-card relative w-full rounded-[24px] border border-[var(--bone-10)] bg-[var(--sys-color)] p-6 shadow-[0_24px_60px_rgba(0,0,0,0.5)]",
            className,
          )}
          style={{ maxWidth: Math.round(width * 0.86) }}
          onClick={(e) => e.stopPropagation()}
        >
          <div className="flex items-center gap-4">
            {icon ? (
              <div className={cn(
                "flex h-11 w-11 shrink-0 items-center justify-center rounded-full [&_svg]:h-5 [&_svg]:w-5",
                iconTone === "danger"
                  ? "danger-3d"
                  : "border border-[var(--bone-15)] bg-[var(--bone-3)] text-[var(--bone-100)]",
              )}>
                {icon}
              </div>
            ) : null}
            <h2 id={titleId} className="min-w-0 flex-1 font-display text-[22px] leading-[1.15] tracking-[-0.01em] text-[var(--bone-100)]">
              {title}
            </h2>
            {headerRight ? <div className="shrink-0">{headerRight}</div> : null}
          </div>

          {description ? <p className="mt-3 text-[13.5px] leading-[1.55] text-[var(--bone-60)]">{description}</p> : null}

          {children ? <div className={cn("mt-5", bodyClassName)}>{children}</div> : null}

          {actions ? <div className="mt-5 flex items-stretch gap-2.5">{actions}</div> : null}
        </div>
      </div>
    </Portal>
  );
}