"use client";

import { type FormEvent, useState } from "react";
import { Loader2, LockKeyhole } from "lucide-react";
import { SecuritySettings } from "@/components/profile/security-settings";
import { AdminWechatBinding } from "@/components/profile/admin-wechat-binding";
import { PersonalCenter, PersonalCenterDetails, PersonalCenterPanels, ProfileNameField, ProfileSection } from "@/components/profile/personal-center";
import { useAdminProfileSection } from "@/components/profile/use-admin-profile-section";
import { adminIdentity } from "@/components/profile/personal-center-model";
import styles from "@/components/profile/profile.module.css";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { apiRequest } from "@/lib/api/client";
import type { AuthUser, MeResponse } from "@/lib/api/types";
import { useAuthStore } from "@/lib/auth/auth-store";

function ProfileForm({ user }: { user: AuthUser }) {
  const [displayName, setDisplayName] = useState(user.display_name ?? "");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const changed = displayName.trim() !== (user.display_name ?? "");

  async function saveProfile(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saving || !changed) return;
    setSaving(true);
    setError("");
    setMessage("");
    try {
      const result = await apiRequest<MeResponse>("/auth/me", {
        method: "PATCH",
        exposeErrorDetail: true,
        body: JSON.stringify({ display_name: displayName.trim() }),
      });
      const current = useAuthStore.getState().user;
      const currentId = current && ("id" in current ? current.id : current.user.id);
      if (!current || currentId !== user.id) return;
      const profile = { display_name: result.user.display_name };
      useAuthStore.setState({
        user: "id" in current
          ? { ...current, ...profile }
          : { ...current, user: { ...current.user, ...profile } },
      });
      setDisplayName(result.user.display_name ?? "");
      setMessage("个人资料已保存");
    } catch (submitError) {
      setError(submitError instanceof Error ? submitError.message : "保存失败，请重试");
    } finally {
      setSaving(false);
    }
  }

  return (
    <form
      onSubmit={saveProfile}
      className={styles.profileForm}
      aria-busy={saving}
    >
      <div className={styles.formGrid}>
        <label className={styles.formField}>
          <span id="profile-username-label">用户名</span>
          <div className={styles.lockedField}>
            <Input
              value={user.username}
              readOnly
              aria-labelledby="profile-username-label"
              aria-describedby="username-help"
              className={styles.textInput}
            />
            <LockKeyhole aria-hidden="true" />
          </div>
          <small id="username-help">由超级管理员分配</small>
        </label>
        <ProfileNameField name="display_name" label="显示名称" value={displayName} onChange={(value) => {
          setDisplayName(value); setMessage(""); setError("");
        }} disabled={saving} maxLength={64} required={false} hint="显示在侧栏与操作记录中" />
      </div>
      <div className={styles.formActions}>
        <Button
          type="submit"
          disabled={saving || !changed}
          className={styles.actionButton}
        >
          {saving ? <Loader2 aria-hidden="true" className={styles.spinner} /> : null}
          {saving ? "正在保存" : "保存资料"}
        </Button>
        <p
          role={error ? "alert" : "status"}
          className={error ? styles.formError : styles.formStatus}
        >
          {error || message}
        </p>
      </div>
    </form>
  );
}

export default function ProfilePage() {
  const storedUser = useAuthStore((state) => state.user);
  const role = useAuthStore((state) => state.role);
  const active = useAdminProfileSection();
  const user = storedUser && ("id" in storedUser ? storedUser : storedUser.user);
  if (!user) return null;

  const identity = adminIdentity(user, role?.display_name);
  return (
    <PersonalCenter identity={identity} active={active}>
      <PersonalCenterPanels active={active} details={<>
        <PersonalCenterDetails identity={identity} editor={<ProfileForm key={user.id} user={user} />} />
        <AdminWechatBinding key={user.id} />
      </>} security={
        <ProfileSection id="security" title="登录与安全" description="管理邮箱验证与登录密码。敏感操作需重新验证。">
          <SecuritySettings key={user.id} />
        </ProfileSection>
      } />
    </PersonalCenter>
  );
}
