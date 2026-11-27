"use client";

import Image from "next/image";
import { type ChangeEvent, type FormEvent, useEffect, useRef, useState } from "react";
import { Camera, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { accountInitial } from "@/lib/account-format";
import { PersonalCenterOverview, ProfileNameField } from "./personal-center";
import { learnerIdentity } from "./personal-center-model";
import styles from "./profile.module.css";
import { ApiError } from "@/lib/api/errors";
import type { LearnerUser } from "@/lib/api/types";
import { useAuthStore } from "@/lib/auth/auth-store";
import { saveLearnerNickname, uploadLearnerAvatar, validateAvatar } from "@/lib/learner-profile";

export function LearnerProfile({ user }: { user: LearnerUser }) {
  const [nickname, setNickname] = useState(user.nickname ?? "");
  const [avatar, setAvatar] = useState<{ file: File; preview: string } | null>(null);
  const [busy, setBusy] = useState<"nickname" | "avatar" | null>(null);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const fileInputRef = useRef<HTMLInputElement>(null);
  const pendingRef = useRef(false);
  const mountedRef = useRef(false);

  useEffect(() => {
    mountedRef.current = true;
    return () => { mountedRef.current = false; };
  }, []);

  useEffect(() => () => {
    if (avatar) URL.revokeObjectURL(avatar.preview);
  }, [avatar]);

  function selectAvatar(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file || pendingRef.current) return;
    setMessage("");
    const invalid = validateAvatar(file);
    if (invalid) { setError(invalid); return; }
    setError("");
    setAvatar({ file, preview: URL.createObjectURL(file) });
  }

  async function save(kind: "nickname" | "avatar") {
    if (pendingRef.current) return;
    pendingRef.current = true;
    setBusy(kind);
    setError("");
    setMessage("");
    try {
      const updated = kind === "avatar" && avatar
        ? await uploadLearnerAvatar(avatar.file)
        : await saveLearnerNickname(nickname);
      const current = useAuthStore.getState();
      if (current.accessMode !== "user" || current.learnerUser !== user) return;
      useAuthStore.setState({ learnerUser: updated });
      if (!mountedRef.current) return;
      if (kind === "avatar") setAvatar(null);
      else setNickname(updated.nickname ?? "");
      setMessage(kind === "avatar" ? "头像已更新" : "昵称已保存");
    } catch (saveError) {
      if (!mountedRef.current) return;
      setError(saveError instanceof ApiError && saveError.status >= 500
        ? "保存暂时失败，请稍后重试，已填写的内容会保留。"
        : saveError instanceof Error ? saveError.message : "保存失败，请重试");
    } finally {
      pendingRef.current = false;
      if (mountedRef.current) setBusy(null);
    }
  }

  function submitNickname(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void save("nickname");
  }

  const avatarUrl = avatar?.preview ?? user.avatar_url;

  const avatarEditor = (
    <div className={styles.avatarEditor}>
      <div className={styles.avatar}>
        {avatarUrl
          ? <Image src={avatarUrl} alt={avatar ? "待保存的头像预览" : "当前头像"} width={72} height={72} unoptimized />
          : <span aria-hidden="true">{accountInitial(user.email, user.nickname, user.id)}</span>}
      </div>
      <input ref={fileInputRef} type="file" accept="image/jpeg,image/png,image/webp" aria-label="选择头像图片" className="sr-only" disabled={Boolean(busy)} onChange={selectAvatar} />
      <Button variant="ghost" type="button" disabled={Boolean(busy)} onClick={() => fileInputRef.current?.click()} className={styles.avatarButton}>
        <Camera aria-hidden="true" />{avatar ? "重新选择" : "更换头像"}
      </Button>
      {avatar ? <div className={styles.avatarActions}>
        <Button type="button" disabled={Boolean(busy)} aria-busy={busy === "avatar"} onClick={() => void save("avatar")}>
          {busy === "avatar" ? <Loader2 className={styles.spinner} aria-hidden="true" /> : null}保存头像
        </Button>
        <Button type="button" variant="ghost" disabled={Boolean(busy)} onClick={() => setAvatar(null)}>取消</Button>
      </div> : null}
      <p className={styles.avatarHint}>JPG、PNG 或 WebP，最大 5MB</p>
    </div>
  );

  return (
    <PersonalCenterOverview identity={learnerIdentity(user)} avatar={avatarEditor} editor={<>
        <form onSubmit={submitNickname} className={styles.profileForm} aria-busy={Boolean(busy)}>
          <div className={styles.formGrid}>
            <ProfileNameField name="nickname" label="昵称" value={nickname} onChange={(value) => { setNickname(value); setError(""); setMessage(""); }}
              disabled={Boolean(busy)} hint={`${Array.from(nickname).length} / 64 个字符`} invalid={Array.from(nickname).length > 64} />
          </div>
          <div className={styles.formActions}>
            <Button type="submit" className={styles.actionButton} disabled={Boolean(busy) || !nickname.trim() || Array.from(nickname).length > 64 || nickname.trim() === (user.nickname ?? "")}>
              {busy === "nickname" ? <Loader2 className={styles.spinner} aria-hidden="true" /> : null}{busy === "nickname" ? "正在保存" : "保存资料"}
            </Button>
            <Button type="button" variant="ghost" disabled={Boolean(busy)} onClick={() => { setNickname(user.nickname ?? ""); setError(""); setMessage(""); }}>重置</Button>
          </div>
        </form>
        {error ? <p role="alert" className={styles.formError}>{error}</p> : null}
        {message ? <p role="status" className={styles.formStatus}>{message}</p> : null}
    </>} />
  );
}
