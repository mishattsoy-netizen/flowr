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
        "inline-flex h-[46px] flex-1 items-center justify-center gap-2 whitespace-nowrap rounded-[14px] px-5 text-[15px] font-semibold leading-none transition-[background-color,border-color,color,filter,box-shadow,opacity] duration-150 ease-out",
        "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--bone-30)] disabled:pointer-events-none disabled:opacity-50",
        variant === "secondary" &&
          "border border-[var(--bone-15)] bg-[var(--bone-5)] text-[var(--bone-100)] hover:border-[var(--bone-30)] hover:bg-[var(--bone-10)]",
        variant === "primary" &&
          "bg-[var(--brand-blue)] text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.18),0_2px_10px_rgba(0,0,0,0.25)] hover:brightness-110",
        variant === "danger" &&
          "bg-[#c2493f] text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.16),0_2px_10px_rgba(0,0,0,0.25)] hover:bg-[#cc554b]",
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
            "flowr-popup-card relative w-full rounded-[28px] border border-[var(--bone-10)] bg-[var(--sys-color)] p-7 shadow-[0_28px_70px_rgba(0,0,0,0.55)]",
            className,
          )}
          style={{ maxWidth: width }}
          onClick={(e) => e.stopPropagation()}
        >
          <div className="flex items-center gap-5">
            {icon ? (
              <div className="flex h-[54px] w-[54px] shrink-0 items-center justify-center rounded-full border border-[var(--bone-15)] bg-[var(--bone-3)] text-[var(--bone-100)] [&_svg]:h-6 [&_svg]:w-6">
                {icon}
              </div>
            ) : null}
            <h2 id={titleId} className="min-w-0 flex-1 font-display text-[27px] leading-[1.14] tracking-[-0.01em] text-[var(--bone-100)]">
              {title}
            </h2>
            {headerRight ? <div className="shrink-0">{headerRight}</div> : null}
          </div>

          {description ? <p className="mt-4 text-[15px] leading-[1.55] text-[var(--bone-60)]">{description}</p> : null}

          {children ? <div className={cn("mt-6", bodyClassName)}>{children}</div> : null}

          {actions ? <div className="mt-7 flex items-stretch gap-3">{actions}</div> : null}
        </div>
      </div>
    </Portal>
  );
}
