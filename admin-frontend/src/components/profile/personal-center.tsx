"use client";

import Image from "next/image";
import Link from "next/link";
import { type MouseEvent, type ReactNode, useId } from "react";
import { CheckCircle2, ShieldCheck, UserRound } from "lucide-react";
import { Input } from "@/components/ui/input";
import type { PersonalCenterIdentity, ProfileDestination } from "./personal-center-model";
import styles from "./profile.module.css";

function ProfileLink({ target, children, className, current }: {
  target: ProfileDestination;
  children: ReactNode;
  className?: string;
  current?: boolean;
}) {
  function navigate(event: MouseEvent<HTMLAnchorElement>) {
    if (target.navigation !== "anchor" || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    const destination = new URL(target.href, window.location.href);
    if (destination.pathname !== window.location.pathname || !["#details", "#security"].includes(destination.hash)) return;
    event.preventDefault();
    if (window.location.hash === destination.hash) return;
    window.history.pushState(window.history.state, "", destination.href);
    window.dispatchEvent(new HashChangeEvent("hashchange"));
  }
  if (target.navigation === "anchor") {
    return <a href={target.href} onClick={navigate} className={className} aria-current={current ? "page" : undefined}>{children}</a>;
  }
  return <Link href={target.href} scroll={false} className={className} aria-current={current ? "page" : undefined}>{children}</Link>;
}

/** Overlapping grid tracks reserve the taller panel without discarding drafts. */
export function PersonalCenterPanels({ active, details, security }: {
  active: "details" | "security";
  details: ReactNode;
  security: ReactNode;
}) {
  return <div className={styles.panelStack}>
    <div className={styles.panel} data-active={active === "details"} aria-hidden={active !== "details"} inert={active !== "details"}>{details}</div>
    <div className={styles.panel} data-active={active === "security"} aria-hidden={active !== "security"} inert={active !== "security"}>{security}</div>
  </div>;
}

export function ProfileNameField({ label, name, value, onChange, disabled, hint, invalid, maxLength, required = true }: {
  label: string;
  name: string;
  value: string;
  onChange: (value: string) => void;
  disabled: boolean;
  hint: string;
  invalid?: boolean;
  maxLength?: number;
  required?: boolean;
}) {
  const id = useId();
  return <label className={styles.formField} htmlFor={id}>
    <span id={`${id}-label`}>{label}</span>
    <Input id={id} name={name} autoComplete="nickname" value={value} onChange={(event) => onChange(event.target.value)}
      disabled={disabled} maxLength={maxLength} required={required} aria-labelledby={`${id}-label`} aria-describedby={`${id}-hint`} aria-invalid={invalid || undefined} className={styles.textInput} />
    <small id={`${id}-hint`}>{hint}</small>
  </label>;
}

function ProfileRows({ children }: { children: ReactNode }) {
  return <dl className={styles.infoRows}>{children}</dl>;
}

function ProfileRow({ label, children }: { label: string; children: ReactNode }) {
  return <div className={styles.infoRow}><dt>{label}</dt><dd>{children}</dd></div>;
}

export function ProfileSection({ id, title, description, children, action }: {
  id: string;
  title: string;
  description?: string;
  children: ReactNode;
  action?: ReactNode;
}) {
  return (
    <section id={id} className={styles.profileSection} aria-labelledby={`${id}-title`}>
      <div className={styles.sectionHeader}>
        <div><h2 id={`${id}-title`}>{title}</h2>{description ? <p>{description}</p> : null}</div>
        {action}
      </div>
      {children}
    </section>
  );
}

/** Stable content slot: parents decide whether to hide a panel or navigate away. */
export function PersonalCenterDetails({ identity, editor }: {
  identity: PersonalCenterIdentity;
  editor: ReactNode;
}) {
  return <>
    <ProfileSection id="details" title="基本资料" description={identity.detailsDescription}>
      {editor}
    </ProfileSection>
    <ProfileSection id="contact" title="联系信息">
      <ProfileRows><ProfileRow label="邮箱"><div className={styles.valueWithAction}>
        <span>{identity.email || "尚未绑定邮箱"}</span>
        <ProfileLink target={identity.emailAction.target} className={styles.textLink}>{identity.emailAction.label}</ProfileLink>
      </div></ProfileRow></ProfileRows>
    </ProfileSection>
    {identity.loginMethods ? <ProfileSection id="identities" title="登录方式" description="已连接的身份共享同一份学习记录。" action={<ProfileLink className={styles.textLink} target={identity.loginMethods.manage}>管理绑定</ProfileLink>}>
      <ProfileRows>
        {identity.loginMethods.items.map((item) => <ProfileRow key={item.id} label={item.label}>
          <div className={styles.valueWithAction}><span>{item.description}</span><span className={styles.inlineStatus} data-tone={item.verified ? "success" : "neutral"}>{item.verified ? "已连接" : "待验证"}</span></div>
        </ProfileRow>)}
      </ProfileRows>
      {!identity.loginMethods.items.length ? <p className={styles.railNote}>暂无可显示的登录方式，请前往登录与安全检查绑定状态。</p> : null}
    </ProfileSection> : null}
  </>;
}

export function PersonalCenterOverview({ identity, avatar, editor }: {
  identity: PersonalCenterIdentity;
  avatar?: ReactNode;
  editor: ReactNode;
}) {
  return <PersonalCenter identity={identity} avatar={avatar}><PersonalCenterDetails identity={identity} editor={editor} /></PersonalCenter>;
}

/** Presentation only. Domain controllers own mutations, permissions and sessions. */
export function PersonalCenter({ identity, active = "details", avatar, children }: {
  identity: PersonalCenterIdentity;
  active?: "details" | "security";
  avatar?: ReactNode;
  children?: ReactNode;
}) {
  const emailStatus = !identity.email ? "未绑定邮箱" : identity.emailVerified ? "邮箱已验证" : "邮箱待验证";
  return (
    <div className={styles.page}>
      <header className={styles.pageHeader}>
        <h1>个人中心</h1>
        <p>管理个人资料与账号安全</p>
      </header>
      <div className={styles.workspace}>
        <aside className={styles.identityRail} aria-label="账号摘要">
          <div className={styles.identityTop}>
            {avatar ?? <div className={styles.avatar}>
              {identity.avatarUrl
                ? <Image src={identity.avatarUrl} alt="当前头像" width={72} height={72} unoptimized />
                : <span aria-hidden="true">{Array.from(identity.name)[0]?.toUpperCase() || "M"}</span>}
            </div>}
            <div className={styles.identityCopy}>
              <h2>{identity.name}</h2>
              <p>{identity.secondaryText}</p>
              <span className={styles.roleLabel}>{identity.accountType}</span>
            </div>
          </div>
          <div className={styles.railDetails}>
            <h3>账号信息</h3>
            <ProfileRows>
              <ProfileRow label="账号 ID">#{identity.accountId}</ProfileRow>
              {identity.username ? <ProfileRow label="用户名">{identity.username}</ProfileRow> : null}
              {identity.createdAt ? <ProfileRow label="加入时间">{identity.createdAt}</ProfileRow> : null}
              {identity.active !== undefined ? <ProfileRow label="账号状态"><span data-tone={identity.active ? "success" : "danger"}>{identity.active ? "正常" : "已停用"}</span></ProfileRow> : null}
            </ProfileRows>
          </div>
          <div className={styles.railDetails}>
            <h3>安全概览</h3>
            <p className={styles.verified} data-verified={identity.emailVerified}>
              {identity.emailVerified ? <CheckCircle2 aria-hidden="true" /> : <ShieldCheck aria-hidden="true" />}{emailStatus}
            </p>
            <p className={styles.railNote}>{identity.securityNote}</p>
            {identity.lastLogin ? <p className={styles.railNote}>最近登录<br /><time>{identity.lastLogin}</time></p> : null}
          </div>
        </aside>
        <div className={styles.contentColumn}>
          <nav className={styles.profileNav} aria-label="个人中心导航">
            <ProfileLink target={identity.navigation.details} current={active === "details"}><UserRound aria-hidden="true" />基本资料</ProfileLink>
            <ProfileLink target={identity.navigation.security} current={active === "security"}><ShieldCheck aria-hidden="true" />登录与安全</ProfileLink>
          </nav>
          <div className={styles.profileBody}>{children}</div>
        </div>
      </div>
    </div>
  );
}
