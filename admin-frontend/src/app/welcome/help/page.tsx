import type { Metadata } from "next";
import { ArrowLeft, Plus } from "lucide-react";
import styles from "../welcome.module.css";

export const metadata: Metadata = {
  title: "常见问题 · MemoGrad",
  icons: { icon: "/welcome/memograd-mark.svg" },
};

const questions = [
  ["MemoGrad 收录了哪些真题？", "收录 2009–2026 年计算机考研 408 统考真题，涵盖数据结构、计算机组成原理、操作系统和计算机网络。你可以按知识点练习，也可以在小程序里按年份练选择题套卷。"],
  ["可以先试用再注册吗？", "在官网选择「四科试练」，就能按学科试做例题并查看解析。微信小程序还支持游客练习，可选 5、10 或 20 题，练习草稿和结果在本机保留 24 小时。"],
  ["手机和电脑上的学习记录怎么同步？", "登录网页版，进入账号设置，按提示关联你的微信小程序账号。两端使用同一学习账号时，就能接着练习和查看错题。"],
  ["错题什么时候再练？", "系统会根据你的复习表现安排下一次复习。打开小程序的「今日复习」，或在网页版错题本里查看到期的题目，随时可以重练。"],
  ["在哪里看 AI 错题诊断？", "在已开启 AI 功能的微信小程序中，打开错题本查看诊断和学习建议。复盘时可以对照原题和解析，核对自己的解题思路。"],
  ["可以自己部署 MemoGrad 吗？", "可以。GitHub 仓库提供 Docker Compose 配置、环境变量示例和题库导入说明。自行部署时，请遵循仓库的非商业使用许可和题库使用说明。"],
];

export default function HelpPage() {
  return (
    <main className={styles.site}>
      <div className={styles.help}>
        <a className={styles.returnLink} href="/welcome"><ArrowLeft size={18} aria-hidden />返回 MemoGrad</a>
        <section className={styles.faq} aria-labelledby="help">
          <h1 id="help">常见问题</h1>
          <div>
            {questions.map(([question, answer]) => (
              <details key={question} name="questions">
                <summary>{question}<Plus size={22} aria-hidden /></summary>
                <p>{answer}</p>
              </details>
            ))}
          </div>
        </section>
      </div>
    </main>
  );
}
