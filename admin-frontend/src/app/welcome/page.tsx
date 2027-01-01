import type { Metadata } from "next";
import Image from "next/image";
import { ArrowRight, ArrowUp, ArrowUpRight, Plus } from "lucide-react";
import { HeroScene } from "./hero-scene";
import { HeroTitle } from "./hero-title";
import { MiniProgram } from "./interactive";
import { CountUp, Reveal } from "./reveal";
import styles from "./welcome.module.css";

export const metadata: Metadata = {
  icons: { icon: "/welcome/memograd-mark.svg" },
  title: "MemoGrad · 考研 408 智能刷题与复习",
  description: "在电脑和微信小程序上练习 408 历年真题，整理错题，按间隔复习计划巩固薄弱考点。",
};

const web = process.env.NEXT_PUBLIC_USER_WEB_BASE_URL || "";
const repository = "https://github.com/ly9098-prog/MemoGrad";

const stats = [
  { value: <CountUp end={2027} prefix="2009–" />, label: "计算机统考真题" },
  { value: <CountUp end={4} suffix=" 科" />, label: "数据结构 · 计组 · 操作系统 · 计网" },
  { value: <CountUp end={238} suffix=" 条" />, label: "公式速记" },
  { value: "自动回流", label: "错题进入间隔复习" },
];

const features = [
  {
    tag: "专项刷题",
    title: "按考点，逐个攻破",
    copy: "四科按章节拆开练，哪里薄弱补哪里。先试做一题，看解析怎么讲清考点。",
    image: "/welcome/practice-screen.webp",
    alt: "MemoGrad 专项刷题界面",
  },
  {
    tag: "真题套卷",
    title: "按年份整套练习",
    copy: "在小程序里按年份练选择题套卷，限时作答、交卷看分，再回到专项补丢分点。",
    image: "/welcome/exam-screen.webp",
    alt: "MemoGrad 真题套卷界面",
  },
  {
    tag: "错题复盘",
    title: "错题会自己回来找你",
    copy: "做错的题自动排进复习计划，到期打开「今日复习」就能重练，不用自己做卡、不用自己排时间表。",
    image: "/welcome/report-screen.webp",
    alt: "MemoGrad 错题复盘界面",
  },
];

const questions = [
  ["可以先试用再注册吗？", "在官网选择「四科试练」，就能按学科试做例题并查看解析。微信小程序还支持游客练习，可选 5、10 或 20 题，练习草稿和结果在本机保留 24 小时。"],
  ["手机和电脑上的学习记录怎么同步？", "登录网页版，进入账号设置，按提示关联你的微信小程序账号。两端使用同一学习账号时，就能接着练习和查看错题。"],
  ["错题什么时候再练？", "系统会根据你的复习表现安排下一次复习。打开小程序的「今日复习」，或在网页版错题本里查看到期的题目，随时可以重练。"],
  ["在哪里看 AI 错题诊断？", "在已开启 AI 功能的微信小程序中，打开错题本查看诊断和学习建议。复盘时可以对照原题和解析，核对自己的解题思路。"],
];

export default function Welcome() {
  return (
    <div className={styles.site} id="top">
      <HeroScene web={web} repository={repository}>
        <div className={styles.copy}>
          <HeroTitle />
          <p>按考点练习 2009–2027 年计算机统考真题。<br className={styles.break} />看解析找出错因，跟着复习计划重练错题。</p>
          <div className={styles.actions}>
            <a className={styles.primary} href={web + "/practice"}>开始刷题 <ArrowRight size={21} aria-hidden /></a>
            <MiniProgram />
          </div>
          <p className={styles.trust}>游客可先试做 5 题 · 无需下载 · 错题自动进入复习</p>
        </div>
      </HeroScene>

      <section className={styles.stats} aria-label="MemoGrad 概览" data-header-contrast>
        <div>
          {stats.map(({ value, label }) => (
            <div key={label}><strong>{value}</strong><span>{label}</span></div>
          ))}
        </div>
      </section>

      <section className={styles.features} aria-labelledby="features-title">
        <div className={styles.sectionHead}>
          <span>产品功能</span>
          <h2 id="features-title">刷题不是终点，<br />记住才是。</h2>
          <p>真题练习、错题复盘、间隔复习和公式速记连成一个闭环：练过、错过、再回来练，直到真正掌握。</p>
        </div>
        <div className={styles.featureGrid}>
          {features.map((feature, index) => (
            <Reveal key={feature.tag} delay={index * 120}>
            <article className={styles.featureCard}>
              <span className={styles.featureIndex}>0{index + 1}</span>
              <div className={styles.featureShot}>
                <Image src={feature.image} alt={feature.alt} width={568} height={1092} unoptimized />
              </div>
              <span>{feature.tag}</span>
              <h3>{feature.title}</h3>
              <p>{feature.copy}</p>
            </article>
            </Reveal>
          ))}
        </div>
      </section>


      <section className={styles.loop} aria-labelledby="loop-title">
        <Reveal>
        <div className={styles.sectionHead}>
          <span>错题闭环</span>
          <h2 id="loop-title">错过的题，<br />会按节奏回来。</h2>
          <p>不用自己做卡，也不用自己排时间表。系统根据你的复习表现安排下一次重练，打开「今日复习」就能接着练。</p>
        </div>
        </Reveal>
        <ol className={styles.loopSteps}>
          {[
            ["练真题", "按考点或按年份套卷，先把题做完。"],
            ["错题入本", "错题自动收进错题本。小程序开启 AI 后，还可查看错题诊断。"],
            ["到期复习", "到了复习时间，题目出现在「今日复习」里。"],
            ["再次检验", "重做一遍，对照解析看思路哪里变了。"],
          ].map(([title, copy], index) => (
            <li key={title}>
              <span>{index + 1}</span>
              <h3>{title}</h3>
              <p>{copy}</p>
            </li>
          ))}
        </ol>
        <Reveal>
        <div className={styles.formulaCard} data-header-contrast>
          <div>
            <span>公式速记</span>
            <h3>238 条公式，碎片时间过一遍。</h3>
            <p>数据结构、计算机组成原理、操作系统、计算机网络四科公式收在一起，排队、通勤时翻几条，不用再翻厚厚的笔记。</p>
          </div>
          <strong>238</strong>
        </div>
        </Reveal>
      </section>

      <section className={styles.faqSection} aria-labelledby="faq-title">
        <div className={styles.faq}>
          <h2 id="faq-title">常见问题</h2>
          <div>
            {questions.map(([question, answer]) => (
              <details key={question} name="welcome-questions">
                <summary>{question}<Plus size={22} aria-hidden /></summary>
                <p>{answer}</p>
              </details>
            ))}
            <a className={styles.moreFaq} href="/welcome/help">查看全部问题 <ArrowRight size={17} aria-hidden /></a>
          </div>
        </div>
      </section>

      <section className={styles.finalCta} aria-labelledby="cta-title">
        <div>
          <h2 id="cta-title">把复习装进你的口袋。</h2>
          <p>先在网页版试做一题，或者打开微信小程序，从今日复习开始。</p>
          <div className={styles.actions}>
            <a className={styles.primary} href={web + "/practice"}>开始刷题 <ArrowRight size={21} aria-hidden /></a>
            <MiniProgram />
          </div>
        </div>
      </section>

      <footer className={styles.footer} data-header-contrast>
        <div>
          <a className={styles.brand} href="#top" aria-label="MemoGrad 首页">
            <Image src="/welcome/memograd-mark.svg" width={36} height={36} unoptimized alt="" />
            <span>Memo<em>Grad</em></span>
          </a>
          <nav className={styles.legal} aria-label="站点链接">
            <a href="/welcome/help">常见问题</a>
            <a href="/agreements/user">用户协议</a>
            <a href="/agreements/privacy">隐私政策</a>
            <a href={repository} target="_blank" rel="noreferrer">GitHub <ArrowUpRight size={15} aria-hidden /></a>
          </nav>
          <a href="#top" aria-label="回到顶部" className={styles.back}><ArrowUp aria-hidden /></a>
        </div>
        <p className={styles.copyright}>© MemoGrad · 考研 408，越练越有底。</p>
      </footer>
    </div>
  );
}
