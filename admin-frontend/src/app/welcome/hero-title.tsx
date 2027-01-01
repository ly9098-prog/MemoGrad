"use client";

import { useSyncExternalStore } from "react";
import styles from "./welcome.module.css";

function subscribe(onChange: () => void) {
  window.addEventListener("popstate", onChange);
  return () => window.removeEventListener("popstate", onChange);
}

const hookRequested = () => new URLSearchParams(location.search).get("hero") === "hook";
const defaultTitle = () => false;

/** 首屏标题：服务端直出默认文案，`?hero=hook` 在客户端切换为悬念版，页面保持静态渲染。 */
export function HeroTitle() {
  const hook = useSyncExternalStore(subscribe, hookRequested, defaultTitle);
  return hook ? (
    <h1 id="intro"><span className={styles.line}><span>错题会自己</span></span><span className={styles.line}><span><em>回来找你<svg viewBox="0 0 180 19" aria-hidden><path d="M3 14Q77 -4 177 9Q110 7 6 19Z" /></svg></em>。</span></span></h1>
  ) : (
    <h1 id="intro"><span className={styles.line}><span>考研 <em>408<svg viewBox="0 0 180 19" aria-hidden><path d="M3 14Q77 -4 177 9Q110 7 6 19Z" /></svg></em>，</span></span><span className={styles.line}><span>越练越有底。</span></span></h1>
  );
}
