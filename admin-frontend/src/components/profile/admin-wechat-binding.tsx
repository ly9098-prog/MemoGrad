"use client";

import { type FormEvent, useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { ProfileRow, ProfileRows, ProfileSection } from "./personal-center";
import { activeRequest, useAdminMiniBinding } from "./use-admin-mini-binding";
import styles from "./profile.module.css";

export function AdminWechatBinding() {
  const { status, pending, busy, error, notice, remaining, act, reload } = useAdminMiniBinding();
  const [editing, setEditing] = useState(false);
  const [password, setPassword] = useState("");
  const errorRef = useRef<HTMLParagraphElement>(null);
  const waiting = activeRequest(pending);
  const confirmed = pending?.state === "mini_confirmed";
  useEffect(() => { if (error) errorRef.current?.focus(); }, [error]);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const done = await act(status?.account ? "unlink" : "start", password);
    setPassword("");
    if (done) setEditing(false);
  }

  return <ProfileSection id="wechat" title="微信小程序账号" description="关联已有学习账号，在小程序使用对应的管理员身份。">
    <div aria-busy={busy}>
      {!status ? <p className={styles.paneDescription} role="status">正在读取关联状态…</p> : <>
        <ProfileRows><ProfileRow label="关联状态"><div className={styles.valueWithAction}>
          <span>{status.account ? `${status.account.nickname} · 学习账号 #${status.account.id}` : "尚未关联微信小程序账号"}</span>
          {!waiting && !editing ? <Button type="button" variant="secondary" disabled={busy || (!status.account && !status.enabled)}
            onClick={() => setEditing(true)}>{status.account ? "解除关联" : "绑定微信"}</Button> : null}
        </div></ProfileRow></ProfileRows>
        {!status.enabled ? <p className={styles.paneDescription}>小程序关联确认暂未开放，支持此功能的版本发布后即可使用。已有的关联仍可解除。</p> : null}
        <p className={styles.paneDescription}>一对一关联，学习记录保留在原账号。关联后，小程序获得当前管理员角色对应的权限，旧学习会话会退出登录。只确认你本人的账号。</p>
        {waiting ? <div className={styles.bindingRequest}>
          <p role="status">{confirmed ? "小程序已同意，请核对学习账号" : "等待小程序确认"}</p>
          {!confirmed && pending?.code ? <>
            <p className={styles.paneDescription}>打开小程序，点击首页头像 →「关联 Web 管理账号」，输入关联码：</p>
            <output aria-label="一次性关联码" className={styles.bindingCode}>{pending.code}</output>
          </> : null}
          {!confirmed && !pending?.code ? <p className={styles.paneDescription}>已恢复当前请求。关联码仅在生成时展示；如未保存，请取消后重新验证密码生成。</p> : null}
          {confirmed && pending?.account ? <p className={styles.bindingTarget}>
            <strong>{pending.account.nickname}</strong><span>学习账号 #{pending.account.id}</span>
          </p> : null}
          <p className={styles.paneDescription}>{remaining > 0
            ? `剩余 ${Math.floor(remaining / 60)} 分 ${String(remaining % 60).padStart(2, "0")} 秒`
            : "请求已到期，请取消后重新生成。"}。小程序同意后，还需在此页完成最终确认。</p>
          <div className={styles.formActions}>
            {confirmed ? <Button type="button" disabled={busy || remaining === 0} onClick={() => void act("complete")}>确认关联此账号</Button> : null}
            <Button type="button" variant="secondary" disabled={busy} onClick={() => void act("cancel")}>取消本次请求</Button>
          </div>
        </div> : null}
        {pending?.state === "cancelled" || pending?.state === "expired" ? <p className={styles.formStatus} role="status">
          {pending.state === "expired" ? "请求已过期" : "本次请求已取消"}，可重新验证密码生成关联码。
        </p> : null}
        {editing && !waiting ? <form onSubmit={submit} className={styles.securityForm}>
          <p className={styles.paneDescription}>{status.account
            ? "解除后，小程序不再通过此关联获得管理员身份。微信登录、账号和学习记录会保留。"
            : "验证当前管理端密码后，生成有效期为 5 分钟的关联码。请在小程序明确同意，再返回此页确认。"}</p>
          <label htmlFor="admin-mini-password">当前管理端密码
            <Input id="admin-mini-password" type="password" autoComplete="current-password" required maxLength={128}
              disabled={busy} value={password} onChange={(event) => setPassword(event.target.value)} className={styles.textInput} />
          </label>
          <div className={styles.formActions}>
            <Button type="submit" disabled={busy} className={styles.actionButton}>{busy ? "正在处理…" : status.account ? "验证并解除关联" : "验证并生成关联码"}</Button>
            <Button type="button" variant="secondary" disabled={busy} onClick={() => { setEditing(false); setPassword(""); }}>取消</Button>
          </div>
        </form> : null}
      </>}
      {error ? <p ref={errorRef} role="alert" tabIndex={-1} className={styles.formError}>{error}</p> : null}
      {error ? <Button type="button" variant="secondary" disabled={busy} onClick={reload}>重新读取状态</Button> : null}
      {notice ? <p className={styles.formStatus} role="status">{notice}</p> : null}
    </div>
  </ProfileSection>;
}
