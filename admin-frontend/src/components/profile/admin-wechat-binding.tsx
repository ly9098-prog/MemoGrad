"use client";

import { type FormEvent, useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { apiRequest } from "@/lib/api/client";
import { ProfileRow, ProfileRows, ProfileSection } from "./personal-center";
import styles from "./profile.module.css";

type Account = { id: number; nickname: string };
type Binding = { enabled: boolean; account: Account | null };
const API = "/auth/wechat-binding";
const requestOptions = { scope: "admin", exposeErrorDetail: true, skipRefresh: true } as const;

function errorMessage(error: unknown) {
  return error instanceof Error ? error.message : "操作未完成，请重试";
}

/** Owns Admin association only; the common personal-center remains presentation. */
export function AdminWechatBinding() {
  const [status, setStatus] = useState<Binding | null>(null);
  const [pending, setPending] = useState<{ proof: string; account: Account } | null>(null);
  const [editing, setEditing] = useState(false);
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [attempt, setAttempt] = useState(0);
  const callbackHash = useRef<string | null>(null);
  const inFlight = useRef(false);
  const mutation = useRef<AbortController | null>(null);
  const errorRef = useRef<HTMLParagraphElement>(null);

  useEffect(() => () => mutation.current?.abort(), []);

  useEffect(() => {
    const controller = new AbortController();
    callbackHash.current ??= window.location.hash;
    const hash = callbackHash.current;
    if (hash.startsWith("#wechat-binding")) {
      window.history.replaceState(window.history.state, "", `${window.location.pathname}${window.location.search}#wechat`);
    }
    async function load() {
      try {
        const result = await apiRequest<Binding>(API, { ...requestOptions, signal: controller.signal });
        if (controller.signal.aborted) return;
        setStatus(result);
        const match = /^#wechat-binding=([a-f0-9]{32})$/.exec(hash);
        if (match) {
          const account = await apiRequest<Account>(`${API}/preview`, {
            ...requestOptions, method: "POST", body: JSON.stringify({ proof: match[1] }), signal: controller.signal,
          });
          if (!controller.signal.aborted) setPending({ proof: match[1], account });
        } else if (hash.startsWith("#wechat-binding")) {
          setError("微信授权未完成或会话已变化，请重新发起绑定。");
        }
      } catch (loadError) {
        if (!controller.signal.aborted) setError(errorMessage(loadError));
      }
    }
    void load();
    return () => controller.abort();
  }, [attempt]);

  useEffect(() => { if (error) errorRef.current?.focus(); }, [error]);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (inFlight.current || !status) return;
    inFlight.current = true;
    const controller = new AbortController();
    mutation.current = controller;
    const options = { ...requestOptions, signal: controller.signal };
    setBusy(true); setError(""); setMessage("");
    try {
      if (pending) {
        const account = await apiRequest<Account>(`${API}/complete`, {
          ...options, method: "POST", body: JSON.stringify({ proof: pending.proof }),
        });
        if (controller.signal.aborted) return;
        setStatus({ ...status, account }); setPending(null);
        callbackHash.current = "";
        setMessage("微信小程序账号已关联，请在小程序重新登录以更新身份。");
      } else if (status.account) {
        await apiRequest(API, { ...options, method: "DELETE", body: JSON.stringify({ current_password: password }) });
        if (controller.signal.aborted) return;
        setStatus({ ...status, account: null });
        setMessage("关联已解除，原学习账号与记录已保留。");
      } else {
        const result = await apiRequest<{ authorization_url: string }>(`${API}/start`, {
          ...options, method: "POST", body: JSON.stringify({ current_password: password }),
        });
        if (controller.signal.aborted) return;
        const url = new URL(result.authorization_url);
        if (url.origin !== "https://open.weixin.qq.com" || url.pathname !== "/connect/qrconnect") {
          throw new Error("微信授权地址无效，请联系平台管理员。");
        }
        window.location.assign(url.href);
      }
      setEditing(false);
    } catch (submitError) {
      if (!controller.signal.aborted) setError(errorMessage(submitError));
    } finally {
      if (!controller.signal.aborted) { setPassword(""); setBusy(false); }
      inFlight.current = false;
    }
  }

  function cancel() {
    setEditing(false); setPending(null); setPassword(""); setError("");
    callbackHash.current = "";
  }

  return <ProfileSection id="wechat" title="微信小程序账号" description="关联已有学习账号，在小程序使用对应的管理员身份。">
    <div aria-busy={busy}>
      {!status ? <p className={styles.paneDescription} role="status">正在读取关联状态…</p> : <>
        <ProfileRows><ProfileRow label="关联状态"><div className={styles.valueWithAction}>
          <span>{status.account ? `${status.account.nickname} · 学习账号 #${status.account.id}` : "尚未关联微信小程序账号"}</span>
          {!pending && !editing ? <Button type="button" variant="secondary" disabled={!status.account && !status.enabled} onClick={() => { setEditing(true); setMessage(""); }}>
            {status.account ? "解除关联" : "绑定微信"}
          </Button> : null}
        </div></ProfileRow></ProfileRows>
        {!status.enabled ? <p className={styles.paneDescription}>微信网站授权暂未开放，请联系平台管理员完成配置后再绑定。已有的关联仍可解除。</p> : null}
        <p className={styles.paneDescription}>每个管理员账号只能关联一个学习账号。关联后，小程序将获得当前管理员角色对应的权限；学习记录仍属于原账号。</p>
        {pending || editing ? <form onSubmit={submit} className={styles.securityForm}>
          {pending ? <>
            <p className={styles.paneDescription}>即将关联：<strong>{pending.account.nickname} · #{pending.account.id}</strong>。请确认这是你本人的小程序账号，确认后该账号将获得你的管理员角色权限。</p>
          </> : <>
            {status.account ? <p className={styles.paneDescription}>解除后，该学习账号将不再通过此关联获得管理员身份。账号、微信登录和学习记录会保留。</p> : <p className={styles.paneDescription}>验证管理端密码后，使用已登录小程序的微信扫码授权，再返回此页确认关联。</p>}
            <label htmlFor="admin-wechat-password">当前管理端密码
              <Input id="admin-wechat-password" type="password" autoComplete="current-password" required maxLength={128}
                disabled={busy} value={password} onChange={(event) => setPassword(event.target.value)} className={styles.textInput} />
            </label>
          </>}
          <div className={styles.formActions}>
            <Button type="submit" disabled={busy} className={styles.actionButton}>
              {busy ? "正在处理…" : pending ? "确认关联此账号" : status.account ? "验证并解除关联" : "验证并前往微信授权"}
            </Button>
            <Button type="button" variant="secondary" disabled={busy} onClick={cancel}>取消</Button>
          </div>
        </form> : null}
      </>}
      {error ? <p ref={errorRef} role="alert" tabIndex={-1} className={styles.formError}>{error}</p> : null}
      {error && !status ? <Button type="button" variant="secondary" onClick={() => { setError(""); setAttempt((value) => value + 1); }}>重新读取</Button> : null}
      {error && pending ? <Button type="button" variant="secondary" disabled={busy} onClick={cancel}>重新发起绑定</Button> : null}
      {message ? <p className={styles.formStatus} role="status">{message}</p> : null}
    </div>
  </ProfileSection>;
}
