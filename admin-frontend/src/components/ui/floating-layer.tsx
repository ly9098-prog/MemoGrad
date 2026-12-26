"use client";

import {
  autoUpdate,
  flip,
  FloatingPortal,
  offset,
  shift,
  size,
  useFloating,
  type Placement,
} from "@floating-ui/react";
import {
  useEffect,
  useCallback,
  useLayoutEffect,
  useMemo,
  useState,
  type CSSProperties,
  type HTMLAttributes,
  type ReactNode,
  type RefObject,
} from "react";
import { cn } from "@/lib/utils";
import styles from "./interaction.module.css";

type FloatingLayerProps = Omit<HTMLAttributes<HTMLDivElement>, "children"> & {
  open?: boolean;
  anchorRef: RefObject<HTMLElement | null>;
  portalContainer?: HTMLElement | null;
  floatingRef?: RefObject<HTMLDivElement | null>;
  onFloatingElementChange?: (element: HTMLDivElement | null) => void;
  placement?: Placement;
  offsetValue?: number;
  viewportPadding?: number;
  sizing?: "content" | "anchor";
  sizingMinWidth?: number;
  maxHeight?: number;
  minHeight?: number;
  zIndex?: number;
  children: ReactNode | (() => ReactNode);
};

const EXIT_DURATION_MS = 130;

export function FloatingLayer({
  open = true,
  anchorRef,
  portalContainer,
  floatingRef,
  onFloatingElementChange,
  placement = "bottom-start",
  offsetValue = 6,
  viewportPadding = 8,
  sizing = "content",
  sizingMinWidth = 0,
  maxHeight = 420,
  minHeight = 80,
  zIndex = 9999,
  className,
  style,
  children,
  ...floatingProps
}: FloatingLayerProps) {
  const [present, setPresent] = useState(open);
  const active = open || present;

  useEffect(() => {
    if (open) {
      if (present) return;
      const frame = requestAnimationFrame(() => setPresent(true));
      return () => cancelAnimationFrame(frame);
    }
    if (!present) return;
    const timeout = window.setTimeout(() => setPresent(false), EXIT_DURATION_MS);
    return () => window.clearTimeout(timeout);
  }, [open, present]);

  const middleware = useMemo(
    () => [
      offset(offsetValue),
      flip({
        boundary: portalContainer ?? "clippingAncestors",
        padding: viewportPadding,
        fallbackPlacements: ["top-start", "bottom-end", "top-end"],
      }),
      shift({
        boundary: portalContainer ?? "clippingAncestors",
        padding: viewportPadding,
      }),
      size({
        boundary: portalContainer ?? "clippingAncestors",
        padding: viewportPadding,
        apply({ availableHeight, availableWidth, rects, elements }) {
          const floating = elements.floating;
          if (!floating) return;
          const measured = sizing === "anchor"
            ? Math.max(rects.reference.width, sizingMinWidth)
            : sizingMinWidth;
          const width = Math.min(measured, availableWidth);
          if (width > 0) {
            floating.style.width = `${width}px`;
            floating.style.minWidth = `${Math.min(measured, availableWidth)}px`;
          }
          const available = Math.max(availableHeight, Math.min(minHeight, availableHeight));
          floating.style.maxHeight = `${Math.min(maxHeight, available)}px`;
        },
      }),
    ],
    [
      maxHeight,
      minHeight,
      offsetValue,
      portalContainer,
      sizing,
      sizingMinWidth,
      viewportPadding,
    ],
  );

  const { refs, floatingStyles, placement: resolvedPlacement, isPositioned } = useFloating({
    open: active,
    strategy: portalContainer ? "absolute" : "fixed",
    placement,
    whileElementsMounted: active ? autoUpdate : undefined,
    middleware,
  });
  useLayoutEffect(() => {
    refs.setReference(active ? anchorRef.current : null);
  }, [active, anchorRef, refs]);
  const setFloatingRef = useCallback(
    (element: HTMLDivElement | null) => {
      refs.setFloating(element);
      if (floatingRef) floatingRef.current = element;
      onFloatingElementChange?.(element);
    },
    [floatingRef, onFloatingElementChange, refs],
  );

  if (!active) return null;

  return (
    <FloatingPortal root={portalContainer ?? undefined}>
      <div
        {...floatingProps}
        ref={setFloatingRef}
        data-focus-passthrough
        data-side={resolvedPlacement.split("-")[0]}
        data-positioned={isPositioned || undefined}
        data-state={open ? "open" : "closed"}
        aria-hidden={open ? undefined : true}
        inert={open ? undefined : true}
        className={cn("admin-content-theme", styles.floating, className)}
        style={
          {
            ...floatingStyles,
            zIndex,
            ...style,
          } satisfies CSSProperties
        }
      >
        {typeof children === "function" ? children() : children}
      </div>
    </FloatingPortal>
  );
}
