import { Children, type ReactNode } from "react";
import Link from "next/link";
import { cn } from "@/lib/utils";
import { buttonVariants } from "@/components/ui/button";

/**
 * Learner surface primitives.
 *
 * The user Web pages sit inside the shared admin shell, so they mirror the
 * admin dashboard's quiet data-surface language. One continuous work surface
 * holds each page; sections inside it are separated by hairlines, tint and
 * spacing rather than nested cards.
 */

export function LearnerPageHeader({
  eyebrow,
  title,
  description,
  actions,
}: {
  eyebrow?: string;
  title: ReactNode;
  description?: ReactNode;
  actions?: ReactNode;
}) {
  return (
    <header className="flex flex-col gap-5 border-b border-border/70 pb-6 sm:flex-row sm:items-end sm:justify-between">
      <div className="min-w-0">
        {eyebrow ? <p className="text-xs font-medium text-primary">{eyebrow}</p> : null}
        <h1
          className={cn(
            "text-[26px] font-medium leading-[1.2] tracking-[-0.03em] text-foreground sm:text-[30px]",
            eyebrow && "mt-2",
          )}
        >
          {title}
        </h1>
        {description ? (
          <p className="mt-2 max-w-2xl text-[13px] leading-6 text-muted-foreground">
            {description}
          </p>
        ) : null}
      </div>
      {actions ? <div className="flex flex-wrap items-center gap-2">{actions}</div> : null}
    </header>
  );
}

/**
 * A module-level card for the study workbench. Cards group whole modules on
 * the canvas; inside a card the content stays flat (rows, hairlines, tint)
 * rather than nesting further containers.
 */
export function LearnerCard({
  children,
  className,
}: {
  children: ReactNode;
  className?: string;
}) {
  return (
    <section
      className={cn(
        "min-w-0 rounded-[22px] border border-border/60 bg-card p-5 shadow-[0_1px_2px_rgba(31,72,100,0.03),0_18px_36px_-30px_rgba(31,72,100,0.35)] sm:p-6",
        className,
      )}
    >
      {children}
    </section>
  );
}

export function LearnerCardHeader({
  title,
  description,
  action,
  className,
}: {
  title: ReactNode;
  description?: ReactNode;
  action?: ReactNode;
  className?: string;
}) {
  return (
    <div className={cn("flex flex-wrap items-start justify-between gap-3", className)}>
      <div className="min-w-0">
        <h2 className="text-[15px] font-semibold leading-6 tracking-[-0.01em] text-foreground">
          {title}
        </h2>
        {description ? (
          <p className="mt-1 text-xs leading-5 text-muted-foreground">{description}</p>
        ) : null}
      </div>
      {action ? <div className="shrink-0">{action}</div> : null}
    </div>
  );
}

/** The single work surface a learner page is built on. */
export function LearnerSurface({
  children,
  className,
}: {
  children: ReactNode;
  className?: string;
}) {
  return (
    <section
      className={cn(
        "min-w-0 overflow-hidden rounded-2xl border border-border/60 bg-card",
        className,
      )}
    >
      {children}
    </section>
  );
}

/**
 * A titled section inside {@link LearnerSurface}. It draws no container of its
 * own; the parent surface and the separators between siblings carry the
 * structure.
 */
export function LearnerSection({
  title,
  description,
  action,
  children,
  className,
  bodyClassName,
}: {
  title?: ReactNode;
  description?: ReactNode;
  action?: ReactNode;
  children: ReactNode;
  className?: string;
  bodyClassName?: string;
}) {
  const hasHeader = Boolean(title || action);
  return (
    <section className={cn("min-w-0 px-5 py-5 sm:px-6 sm:py-6", className)}>
      {hasHeader ? (
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            {title ? (
              <h2 className="text-[15px] font-semibold leading-6 tracking-[-0.01em] text-foreground">
                {title}
              </h2>
            ) : null}
            {description ? (
              <p className="mt-1 text-xs leading-5 text-muted-foreground">{description}</p>
            ) : null}
          </div>
          {action ? <div className="shrink-0">{action}</div> : null}
        </div>
      ) : null}
      <div className={cn(hasHeader && "mt-4", bodyClassName)}>{children}</div>
    </section>
  );
}

/**
 * A flat metric band inside the work surface. Cells share one background and
 * hairline separators; no nested strip container or shadow.
 */
export function LearnerMetricBand({
  children,
  className,
}: {
  children: ReactNode;
  className?: string;
}) {
  return (
    <div
      className={cn(
        "grid grid-cols-2 bg-[linear-gradient(180deg,#f7fbfe,#ffffff)] sm:grid-cols-4",
        className,
      )}
    >
      {Children.toArray(children).map((child, index) => (
        <div
          key={index}
          className={cn(
            "min-w-0",
            index % 2 === 1 && "border-l border-border/60",
            index >= 2 && "border-t border-border/60",
            index > 0 && "sm:border-l sm:border-border/60",
            index >= 2 && "sm:border-t-0",
          )}
        >
          {child}
        </div>
      ))}
    </div>
  );
}

export type SegmentItem<T extends string | number> = {
  value: T;
  label: ReactNode;
  icon?: ReactNode;
  ariaLabel?: string;
};

export function LearnerSegmented<T extends string | number>({
  items,
  value,
  onChange,
  ariaLabel,
  className,
  fullWidth = false,
}: {
  items: SegmentItem<T>[];
  value: T;
  onChange: (value: T) => void;
  ariaLabel: string;
  className?: string;
  fullWidth?: boolean;
}) {
  return (
    <div
      role="group"
      aria-label={ariaLabel}
      className={cn(
        "inline-flex items-center gap-0.5 rounded-full bg-secondary/70 p-1",
        fullWidth && "flex w-full",
        className,
      )}
    >
      {items.map((item) => {
        const active = item.value === value;
        return (
          <button
            key={String(item.value)}
            type="button"
            aria-pressed={active}
            aria-label={item.ariaLabel}
            onClick={() => onChange(item.value)}
            className={cn(
              "inline-flex h-8 items-center justify-center gap-1.5 rounded-full px-3 text-xs font-medium transition-colors duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring motion-reduce:transition-none",
              fullWidth && "flex-1",
              active
                ? "bg-card text-foreground shadow-[0_1px_2px_rgba(21,43,59,0.08),0_2px_8px_-4px_rgba(21,43,59,0.18)]"
                : "text-muted-foreground hover:text-foreground",
            )}
          >
            {item.icon}
            {item.label}
          </button>
        );
      })}
    </div>
  );
}

export function LearnerEmpty({
  icon,
  title,
  description,
  action,
  className,
}: {
  icon?: ReactNode;
  title: ReactNode;
  description?: ReactNode;
  action?: ReactNode;
  className?: string;
}) {
  return (
    <div
      className={cn("grid place-items-center px-5 py-10 text-center", className)}
    >
      <div>
        {icon ? (
          <span className="mx-auto grid h-9 w-9 place-items-center rounded-lg bg-secondary/70 text-muted-foreground">
            {icon}
          </span>
        ) : null}
        <p className="mt-3 text-sm font-medium text-foreground">{title}</p>
        {description ? (
          <p className="mt-1 max-w-sm text-xs leading-5 text-muted-foreground">{description}</p>
        ) : null}
        {action ? <div className="mt-4 flex justify-center">{action}</div> : null}
      </div>
    </div>
  );
}

/** Link styled with the shared button variants (primary/secondary/ghost). */
export function LearnerLinkButton({
  href,
  variant = "primary",
  size = "md",
  className,
  children,
}: {
  href: string;
  variant?: "primary" | "secondary" | "ghost" | "success";
  size?: "sm" | "md";
  className?: string;
  children: ReactNode;
}) {
  return (
    <Link
      href={href}
      className={cn(buttonVariants({ variant, size }), "no-underline", className)}
    >
      {children}
    </Link>
  );
}

/** Small mono meta used for dates, counts and units. */
export function LearnerMeta({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <span className={cn("text-[11px] tabular-nums text-muted-foreground", className)}>
      {children}
    </span>
  );
}