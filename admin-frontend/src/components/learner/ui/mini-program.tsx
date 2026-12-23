"use client";

import Image from "next/image";
import { QrCode } from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import styles from "./mini-program.module.css";

export function MiniProgram({ compact = false, prominent = false }: { compact?: boolean; prominent?: boolean }) {
  return (
    <Dialog>
      <DialogTrigger className={styles.trigger} data-prominent={prominent} aria-label="查看微信小程序码" title="微信小程序">
        <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" fill="none">
          <circle cx="12" cy="12" r="12" fill="currentColor" />
          <path
            d="M 8 11.3 C 3.8 12.4 4 18.8 8.5 18.8 C 10.6 18.8 12 17.3 12 15.1 V 8.9 C 12 6.7 13.4 5.2 15.5 5.2 C 20 5.2 20.2 11.6 16 12.7"
            stroke="white"
            strokeWidth="2.1"
            strokeLinecap="round"
          />
        </svg>
        {!compact && <span>{prominent ? "微信小程序" : "小程序"}</span>}
        {prominent && <QrCode aria-hidden="true" />}
      </DialogTrigger>
      <DialogContent className="admin-content-theme max-w-[340px] rounded-2xl text-center">
        <DialogTitle className="px-6 font-sans text-lg font-semibold">MemoGrad 小程序</DialogTitle>
        <Image
          src="/images/memograd-mini.jpg"
          alt="MemoGrad 微信小程序码"
          width={430}
          height={430}
          unoptimized
          className="mx-auto mt-5 h-auto w-full max-w-[236px]"
        />
        <DialogDescription>使用微信扫一扫，打开小程序</DialogDescription>
      </DialogContent>
    </Dialog>
  );
}
