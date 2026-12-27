"use client";

import {
  createContext,
  useContext,
  useLayoutEffect,
  useState,
  useSyncExternalStore,
  type CSSProperties,
  type ReactNode,
} from "react";
import NumberFlow, { type Format } from "@number-flow/react";
import { cn } from "@/lib/utils";
import styles from "./interaction.module.css";

const transformTiming = { duration: 700, easing: "cubic-bezier(0.16, 1, 0.3, 1)" };
const opacityTiming = { duration: 220, easing: "ease-out" };
const FORMATTED_NUMBER = /^([+-]?\d[\d,，]*(?:\.\d+)?)(\s*(?:%|ms|s|k|K|M|B|万|亿|次|题|人|天|秒))?$/;
const REDUCED_MOTION_QUERY = "(prefers-reduced-motion: reduce)";
const MOUNT_SETTLE_MIN_MS = 140;
const MOUNT_SETTLE_MAX_MS = 1100;
const MOUNT_QUIET_FRAME_MS = 25;
const MOUNT_QUIET_FRAME_COUNT = 2;
const NumberFlowMotionContext = createContext(true);
const subscribeHydration = () => () => {};
const getClientHydration = () => true;
const getServerHydration = () => false;
const pendingMountAnimations = new Map<symbol, { startedAt: number; start: () => void }>();
let mountAnimationFrame = 0;
let previousFrameTime = 0;
let quietFrameCount = 0;

function subscribeReducedMotion(onStoreChange: () => void) {
  const mediaQuery = window.matchMedia(REDUCED_MOTION_QUERY);
  mediaQuery.addEventListener("change", onStoreChange);
  return () => mediaQuery.removeEventListener("change", onStoreChange);
}

const getReducedMotion = () => window.matchMedia(REDUCED_MOTION_QUERY).matches;
const getServerReducedMotion = () => false;

function pollMountAnimations(now: number) {
  mountAnimationFrame = 0;
  const frameDelta = previousFrameTime ? now - previousFrameTime : 0;
  previousFrameTime = now;
  quietFrameCount = frameDelta > 0 && frameDelta <= MOUNT_QUIET_FRAME_MS
    ? quietFrameCount + 1
    : 0;

  const ready: Array<[symbol, () => void]> = [];
  for (const [key, animation] of pendingMountAnimations) {
    const elapsed = now - animation.startedAt;
    const quiet = elapsed >= MOUNT_SETTLE_MIN_MS && quietFrameCount >= MOUNT_QUIET_FRAME_COUNT;
    if (quiet || elapsed >= MOUNT_SETTLE_MAX_MS) ready.push([key, animation.start]);
  }
  for (const [key, start] of ready) {
    pendingMountAnimations.delete(key);
    start();
  }

  if (pendingMountAnimations.size) {
    mountAnimationFrame = requestAnimationFrame(pollMountAnimations);
  } else {
    previousFrameTime = 0;
    quietFrameCount = 0;
  }
}

function scheduleMountAnimation(start: () => void) {
  if (typeof requestAnimationFrame !== "function") {
    const timer = setTimeout(start, MOUNT_SETTLE_MIN_MS);
    return () => clearTimeout(timer);
  }

  const key = Symbol("mount-animation");
  pendingMountAnimations.set(key, { startedAt: performance.now(), start });
  if (!mountAnimationFrame) {
    previousFrameTime = 0;
    quietFrameCount = 0;
    mountAnimationFrame = requestAnimationFrame(pollMountAnimations);
  }
  return () => {
    pendingMountAnimations.delete(key);
    if (!pendingMountAnimations.size && mountAnimationFrame) {
      cancelAnimationFrame(mountAnimationFrame);
      mountAnimationFrame = 0;
      previousFrameTime = 0;
      quietFrameCount = 0;
    }
  };
}

type ParsedNumericValue = {
  value: number;
  suffix?: string;
  fractionDigits?: number;
};

function parseNumericValue(value: number | string | null | undefined): ParsedNumericValue | null {
  if (typeof value === "number") return Number.isFinite(value) ? { value } : null;
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  if (!trimmed || trimmed === "--" || trimmed.startsWith("--")) return null;
  const match = FORMATTED_NUMBER.exec(trimmed);
  if (!match) return null;
  const numeric = Number(match[1].replace(/[,，]/g, ""));
  if (!Number.isFinite(numeric)) return null;
  const fractionDigits = match[1].includes(".") ? match[1].split(".")[1].length : undefined;
  return {
    value: numeric,
    suffix: match[2] || undefined,
    fractionDigits,
  };
}

function formatAccessibleValue(
  numeric: number,
  locale: Intl.LocalesArgument,
  format?: Format,
) {
  try {
    return new Intl.NumberFormat(locale, format).format(numeric);
  } catch {
    return String(numeric);
  }
}

export function NumberFlowMotionScope({
  enabled,
  children,
}: {
  enabled: boolean;
  children: ReactNode;
}) {
  return (
    <NumberFlowMotionContext.Provider value={enabled}>
      {children}
    </NumberFlowMotionContext.Provider>
  );
}

export function AnimatedNumber({
  value,
  locale = "zh-CN",
  format,
  prefix,
  suffix,
  className,
  style,
  fallback,
  ariaLabel,
  animated,
}: {
  value: number | string | null | undefined;
  locale?: Intl.LocalesArgument;
  format?: Format;
  prefix?: string;
  suffix?: string;
  className?: string;
  style?: CSSProperties;
  fallback?: ReactNode;
  ariaLabel?: string;
  animated?: boolean;
}) {
  const inheritedAnimated = useContext(NumberFlowMotionContext);
  const motionEnabled = animated ?? inheritedAnimated;
  const parsed = parseNumericValue(value);
  if (parsed === null) {
    return (
      <span className={cn("tabular-nums", className)} style={style} aria-label={ariaLabel}>
        {fallback ?? (typeof value === "string" ? value : "—")}
      </span>
    );
  }

  const resolvedSuffix = suffix ?? parsed.suffix;
  const resolvedFormat = format ?? (
    parsed.fractionDigits
      ? { minimumFractionDigits: parsed.fractionDigits, maximumFractionDigits: parsed.fractionDigits }
      : undefined
  );
  const formattedValue = formatAccessibleValue(parsed.value, locale, resolvedFormat);
  const accessibleValue = ariaLabel ?? (
    `${prefix ?? ""}${formattedValue}${resolvedSuffix ?? ""}`
  );

  if (!motionEnabled) {
    // Static readouts need neither shadow DOM nor animation subscriptions.
    return (
      <span className={cn(styles.number, "tabular-nums", className)} style={style} aria-label={accessibleValue}>
        {prefix}{formattedValue}{resolvedSuffix}
      </span>
    );
  }

  return (
    <RollingNumber
      value={parsed.value} locale={locale} format={resolvedFormat}
      prefix={prefix} suffix={resolvedSuffix} className={className}
      style={style} ariaLabel={accessibleValue}
    />
  );
}

function RollingNumber({
  value, locale, format, prefix, suffix, className, style, ariaLabel,
}: {
  value: number;
  locale: Intl.LocalesArgument;
  format?: Format;
  prefix?: string;
  suffix?: string;
  className?: string;
  style?: CSSProperties;
  ariaLabel: string;
}) {
  const hydrated = useSyncExternalStore(subscribeHydration, getClientHydration, getServerHydration);
  const reducedMotion = useSyncExternalStore(subscribeReducedMotion, getReducedMotion, getServerReducedMotion);
  const [mountAnimationComplete, setMountAnimationComplete] = useState(false);
  const settlingMount = hydrated && !reducedMotion && !mountAnimationComplete && value !== 0;

  useLayoutEffect(() => {
    if (!settlingMount) return;
    return scheduleMountAnimation(() => setMountAnimationComplete(true));
  }, [settlingMount]);

  return (
    <NumberFlow
      value={settlingMount ? 0 : value}
      locales={locale}
      format={format}
      prefix={prefix}
      suffix={suffix}
      animated={!settlingMount}
      respectMotionPreference
      transformTiming={transformTiming}
      spinTiming={transformTiming}
      opacityTiming={opacityTiming}
      className={cn(styles.number, className)}
      style={style}
      aria-label={ariaLabel}
    />
  );
}
