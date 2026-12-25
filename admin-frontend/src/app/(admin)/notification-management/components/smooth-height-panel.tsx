"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import styles from "./notification-management.module.css";

export function SmoothHeightPanel({
  id,
  role,
  ariaLabelledBy,
  contentKey,
  children,
}: {
  id?: string;
  role?: "tabpanel";
  ariaLabelledBy?: string;
  contentKey: string;
  children: ReactNode;
}) {
  const panelRef = useRef<HTMLDivElement>(null);
  const contentRef = useRef<HTMLDivElement>(null);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    const panel = panelRef.current;
    const content = contentRef.current;
    if (!panel || !content) return;
    let previousWidth = content.getBoundingClientRect().width;
    let restoreFrame = 0;
    let measureFrame = 0;
    let resizeActive = false;
    let resizeTimer = 0;

    const handleWindowResize = () => {
      resizeActive = true;
      window.clearTimeout(resizeTimer);
      resizeTimer = window.setTimeout(() => {
        resizeActive = false;
      }, 180);
    };
    window.addEventListener("resize", handleWindowResize, { passive: true });

    const applyHeight = () => {
      const rect = content.getBoundingClientRect();
      if (rect.height <= 0) return;
      const style = window.getComputedStyle(panel);
      const borderHeight =
        parseFloat(style.borderTopWidth) + parseFloat(style.borderBottomWidth);
      const nextHeight = rect.height + borderHeight;
      if (Math.abs(rect.width - previousWidth) > 0.5) {
        previousWidth = rect.width;
        if (resizeActive) {
          panel.style.transition = "none";
          panel.style.height = `${nextHeight}px`;
          cancelAnimationFrame(restoreFrame);
          restoreFrame = requestAnimationFrame(() => {
            panel.style.transition = "";
          });
          return;
        }
      }
      panel.style.height = `${nextHeight}px`;
    };

    applyHeight();
    measureFrame = requestAnimationFrame(() => {
      panel.dataset.measured = "true";
      setReady(true);
    });

    if (typeof ResizeObserver === "undefined") {
      return () => {
        window.removeEventListener("resize", handleWindowResize);
        window.clearTimeout(resizeTimer);
        cancelAnimationFrame(measureFrame);
        cancelAnimationFrame(restoreFrame);
      };
    }

    const observer = new ResizeObserver(applyHeight);
    observer.observe(content);
    return () => {
      observer.disconnect();
      window.removeEventListener("resize", handleWindowResize);
      window.clearTimeout(resizeTimer);
      cancelAnimationFrame(measureFrame);
      cancelAnimationFrame(restoreFrame);
    };
  }, []);

  return (
    <div
      ref={panelRef}
      id={id}
      role={role}
      aria-labelledby={ariaLabelledBy}
      className={styles.panel}
    >
      <div ref={contentRef} className={styles.panelInner}>
        <div key={contentKey} className={ready ? styles.panelContent : undefined}>
          {children}
        </div>
      </div>
    </div>
  );
}
