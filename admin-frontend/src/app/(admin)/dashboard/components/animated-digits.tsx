"use client";

import type { Format } from "@number-flow/react";
import { AnimatedNumber } from "@/components/ui/animated-number";

export function AnimatedDigits({
  value,
  suffix,
  format,
  ariaLabel,
}: {
  value: number | string;
  metricKey?: string;
  suffix?: string;
  format?: Format;
  ariaLabel?: string;
}) {
  return (
    <AnimatedNumber
      value={value}
      locale="zh-CN"
      suffix={suffix}
      format={format}
      ariaLabel={ariaLabel}
    />
  );
}
