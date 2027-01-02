"use client";

import Image from "next/image";
import { useEffect, useRef, useState } from "react";
import { ArrowRight, ArrowUpRight, Check, MessageCircle, X } from "lucide-react";
import { Dialog, DialogContent, DialogDescription, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { previewSize, previewUrl, screens } from "./timeline";
import styles from "./welcome.module.css";

export function MiniProgram() {
  return (
    <Dialog>
      <DialogTrigger className={styles.secondary}>
        <span className={styles.chat} aria-hidden><MessageCircle /><MessageCircle /></span>
        微信小程序
      </DialogTrigger>
      <DialogContent className={`max-w-sm text-center ${styles.glassDialog}`} overlayClassName={styles.glassOverlay}>
        <DialogTitle>微信打开 MemoGrad</DialogTitle>
        <Image className="mx-auto my-5" src="/images/memograd-mini.jpg" width={210} height={210} unoptimized alt="MemoGrad 微信小程序码" />
        <DialogDescription>用微信扫一扫，或保存小程序码后在微信中识别。</DialogDescription>
      </DialogContent>
    </Dialog>
  );
}

const subjects = [
  {
    title: "数据结构", icon: "tree", topic: "二叉树",
    prompt: "一棵非空二叉树有 8 个度为 2 的结点、5 个度为 1 的结点。它有多少个叶结点？",
    options: ["5 个", "8 个", "9 个", "13 个"], answer: 2,
    explanation: "每个度为 2 的结点引出两条边，度为 1 的结点引出一条。全树共有 8 × 2 + 5 = 21 条边，即 22 个结点。减去 13 个非叶结点，还剩 9 个叶结点。",
  },
  {
    title: "计算机组成原理", icon: "chip", topic: "存储系统",
    prompt: "某计算机按字节编址，主存地址为 32 位，Cache 每块大小为 64 字节。块内地址占多少位？",
    options: ["4 位", "6 位", "8 位", "26 位"], answer: 1,
    explanation: "每块有 64 个可独立寻址的字节。因为 64 = 2⁶，所以地址的低 6 位就能标明字节在块内的位置。",
  },
  {
    title: "操作系统", icon: "terminal", topic: "进程调度",
    prompt: "采用时间片轮转调度时，正在运行的进程用完时间片，尚未完成且没有阻塞。它将进入哪种状态？",
    options: ["就绪态", "阻塞态", "终止态", "创建态"], answer: 0,
    explanation: "时间片用完后，进程让出处理机。它仍然具备运行条件，所以回到就绪队列，等待下一次调度。",
  },
  {
    title: "计算机网络", icon: "network", topic: "IP 地址",
    prompt: "IPv4 子网 192.168.1.0/26 中，可分配给普通主机的地址有多少个？",
    options: ["26 个", "32 个", "64 个", "62 个"], answer: 3,
    explanation: "前缀占 26 位，主机号还剩 6 位，共有 64 个地址。去掉网络地址 .0 和广播地址 .63，剩下 62 个可用地址。",
  },
];

function PracticeQuestion({ subject }: { subject: typeof subjects[number] }) {
  const [choice, setChoice] = useState<number | null>(null);
  const answered = choice !== null;
  return (
    <>
      <DialogTitle className="pr-7 text-xl">{subject.title} · {subject.topic}</DialogTitle>
      <DialogDescription className="text-base leading-7 text-foreground">{subject.prompt}</DialogDescription>
      <div className={styles.options}>
        {subject.options.map((option, index) => {
          const correct = index === subject.answer;
          const marked = answered && (correct || index === choice);
          return (
            <button
              key={option}
              aria-disabled={answered}
              aria-pressed={index === choice}
              data-result={marked ? (correct ? "correct" : "wrong") : undefined}
              onClick={() => { if (!answered) setChoice(index); }}
            >
              {"ABCD"[index]}. {option}
              {marked && (correct ? <Check size={20} aria-label="正确" /> : <X size={20} aria-label="错误" />)}
            </button>
          );
        })}
      </div>
      <div aria-live="polite">
        {answered && (
          <div className={styles.answer}>
            {choice === subject.answer && <span className={styles.confetti} aria-hidden="true">{Array.from({ length: 14 }, (_, i) => <i key={i} style={{ "--i": i } as React.CSSProperties} />)}</span>}
            <strong>{choice === subject.answer ? "答对了！" : "再看一下思路，正确答案是 " + "ABCD"[subject.answer] + "。"}</strong>
            <p>{subject.explanation}</p>
            <button onClick={() => setChoice(null)}>重新作答</button>
          </div>
        )}
      </div>
    </>
  );
}

export function SubjectPractice() {
  return (
    <section id="subjects" className={styles.subjects} aria-label="四科试练">
      <div>
        {subjects.map((subject) => (
          <Dialog key={subject.icon}>
            <DialogTrigger className={styles.subject}>
              <Image src={"/welcome/" + subject.icon + ".webp"} alt="" width={96} height={96} unoptimized />
              <span>{subject.title}<small>试做一题 <ArrowUpRight size={16} aria-hidden /></small></span>
            </DialogTrigger>
            <DialogContent className={`max-w-lg ${styles.glassDialog}`} overlayClassName={styles.glassOverlay}><PracticeQuestion subject={subject} /></DialogContent>
          </Dialog>
        ))}
      </div>
    </section>
  );
}

function StaticPreview({ view }: { view: typeof screens[number] }) {
  const [failed, setFailed] = useState(false);
  if (failed) {
    return <button className={styles.secondary} onClick={() => setFailed(false)}>预览加载失败，点击重试</button>;
  }
  return <Image src={previewUrl(view.key)} unoptimized alt={view.label + "界面示例"} {...previewSize}
    onError={() => setFailed(true)} />;
}

export function ProductTour({ web, screen, onSelect, staticPreview = false }: {
  web: string;
  screen: number;
  onSelect: (index: number) => void;
  staticPreview?: boolean;
}) {
  const view = screens[screen];
  const section = useRef<HTMLElement>(null);
  const [inView, setInView] = useState(false);
  useEffect(() => {
    if (!staticPreview || !section.current) return;
    const observer = new IntersectionObserver(entries => {
      if (!entries.some(entry => entry.isIntersecting)) return;
      setInView(true);
      observer.disconnect();
    });
    observer.observe(section.current);
    return () => observer.disconnect();
  }, [staticPreview]);
  return (
    <section ref={section} id="features" className={styles.tour} aria-labelledby="tour-title">
      <div className={styles.copy}>
        <h2 id="tour-title">把复习装进<br />你的口袋。</h2>
        <div className={styles.selectors}>
          {screens.map(({ key, label }, index) => (
            <button key={key} aria-pressed={index === screen} onClick={() => onSelect(index)}>
              {label}
            </button>
          ))}
        </div>
        <p aria-live="polite">{view.copy}</p>
        <div className={styles.actions}>
          <MiniProgram />
          <a className={styles.primary} href={web + "/practice"}>网页版刷题 <ArrowRight size={19} aria-hidden /></a>
        </div>
      </div>
      {staticPreview && inView && <StaticPreview key={view.key} view={view} />}
      {staticPreview && !inView && (
        <noscript><Image src={previewUrl(view.key)} unoptimized alt={view.label + "界面示例"} {...previewSize} /></noscript>
      )}
      {!staticPreview && (
        <span className="sr-only" role="img" aria-label={view.label + "界面示例"} />
      )}
    </section>
  );
}
