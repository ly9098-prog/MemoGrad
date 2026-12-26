import type { Metadata } from "next";
import Image from "next/image";
import { ArrowRight, ArrowUp, ArrowUpRight } from "lucide-react";
import { HeroScene } from "./hero-scene";
import { MiniProgram } from "./interactive";
import styles from "./welcome.module.css";

export const metadata: Metadata = {
  icons: { icon: "/welcome/memograd-mark.svg" },
  title: "MemoGrad · 考研 408 智能刷题与复习",
  description: "在电脑和微信小程序上练习 408 历年真题，整理错题，按间隔复习计划巩固薄弱考点。",
};

const web = process.env.NEXT_PUBLIC_USER_WEB_BASE_URL || "";
const repository = "https://github.com/ly9098-prog/MemoGrad";
export default function Welcome() {
  return (
    <div className={styles.site} id="top">
      <HeroScene web={web} repository={repository}>
        <div className={styles.copy}>
          <h1 id="intro">考研 <em>408<svg viewBox="0 0 180 19" aria-hidden><path d="M3 14Q77 -4 177 9Q110 7 6 19Z" /></svg></em>，<br />越练越有底。</h1>
          <p>按考点练习 2009–2026 年计算机统考真题。<br className={styles.break} />用 AI 找出错因，跟着复习计划重练错题。</p>
          <div className={styles.actions}>
            <a className={styles.primary} href={web + "/practice"}>开始刷题 <ArrowRight size={21} aria-hidden /></a>
            <MiniProgram />
          </div>
        </div>
      </HeroScene>
      <footer className={styles.footer}>
        <div>
          <a className={styles.brand} href="#top" aria-label="MemoGrad 首页">
            <Image src="/welcome/memograd-mark.svg" width={40} height={40} unoptimized alt="" />MemoGrad
          </a>
          <nav className={styles.legal} aria-label="站点链接">
            <a href="/welcome/help">常见问题</a>
            <a href="/agreements/user">用户协议</a>
            <a href="/agreements/privacy">隐私政策</a>
            <a href={repository} target="_blank" rel="noreferrer">GitHub <ArrowUpRight size={15} aria-hidden /></a>
          </nav>
          <a href="#top" aria-label="回到顶部" className={styles.back}><ArrowUp aria-hidden /></a>
        </div>
      </footer>
    </div>
  );
}
