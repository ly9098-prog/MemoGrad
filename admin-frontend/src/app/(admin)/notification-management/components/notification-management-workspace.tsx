"use client";

import { useId, useState } from "react";
import { BellRing, History, PenLine, ShieldAlert } from "lucide-react";
import { useAuthStore } from "@/lib/auth/auth-store";
import { resolveNotificationView } from "@/lib/notifications/compose";
import { ManagementPage } from "@/components/admin/management-ui";
import { NotificationCompose } from "./notification-compose";
import { useNotificationComposeFlow } from "./notification-compose-flow";
import { NotificationHistory } from "./notification-history";

const tabs = [
  { value: "compose", label: "新建通知", icon: PenLine },
  { value: "history", label: "发送历史", icon: History },
] as const;

type NotificationTab = (typeof tabs)[number]["value"];

function NotificationManagementTabs({
  active, onChange, busy, panelId,
}: {
  active: NotificationTab;
  onChange: (tab: NotificationTab) => void;
  busy: boolean;
  panelId: string;
}) {
  return (
    <div
      role="tablist"
      aria-label="通知管理功能"
      className="inline-flex shrink-0 rounded-xl border border-border/80 bg-[#e7eef6] p-1"
    >
      {tabs.map(({ value, label, icon: Icon }) => (
        <button
          key={value}
          id={panelId + value}
          type="button"
          role="tab"
          tabIndex={active === value ? 0 : -1}
          aria-selected={active === value}
          aria-controls={panelId}
          disabled={busy && active !== value}
          onClick={() => onChange(value)}
          onKeyDown={(event) => {
            if (busy || !["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) return;
            event.preventDefault();
            const first = event.key === "Home" || (event.key !== "End" && active === "history");
            const next = first ? "compose" : "history";
            onChange(next);
            document.getElementById(panelId + next)?.focus();
          }}
          className="inline-flex h-9 flex-1 items-center justify-center gap-2 rounded-[9px] px-4 text-sm! font-medium! whitespace-nowrap text-muted-foreground transition hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring disabled:opacity-60 aria-selected:bg-card aria-selected:font-semibold! aria-selected:text-primary aria-selected:shadow-[0_2px_5px_#2845681a]"
        >
          <Icon className="size-4" aria-hidden="true" />{label}
        </button>
      ))}
    </div>
  );
}

export function NotificationManagementWorkspace() {
  const permissions = useAuthStore((state) => state.permissions);
  const [tab, setTab] = useState<NotificationTab>("compose");
  const view = resolveNotificationView(permissions, tab);
  const panelId = useId();
  const flow = useNotificationComposeFlow();

  return (
    <ManagementPage className="mx-auto max-w-[1280px] space-y-5 pb-0 sm:space-y-7">
      <header className="flex flex-col gap-5 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-center gap-3.5">
          <span className="grid size-12 shrink-0 place-items-center rounded-2xl border border-white bg-gradient-to-br from-white to-[#d6e8fa] text-primary shadow-[0_4px_12px_#315d8710]">
            <BellRing className="size-6" strokeWidth={1.8} aria-hidden="true" />
          </span>
          <div>
            <h1 className="text-2xl font-semibold tracking-tight sm:text-[28px]">通知管理</h1>
            <p className="mt-1 text-[13px] text-muted-foreground">
              {view.showCompose ? "向 Web 学习端和小程序发送站内通知" : "查看站内通知的发送记录"}
            </p>
          </div>
        </div>
        {view.showTabs && (
          <NotificationManagementTabs
            active={view.activeTab}
            onChange={setTab}
            busy={flow.isPreviewing || flow.isSending}
            panelId={panelId}
          />
        )}
      </header>
      <div
        id={panelId}
        role={view.showTabs ? "tabpanel" : undefined}
        aria-labelledby={view.showTabs ? panelId + view.activeTab : undefined}
        className="rounded-[20px] border border-border/85 bg-card shadow-[0_12px_36px_-14px_#284d741c]"
      >
        {view.showCompose && <NotificationCompose flow={flow} />}
        {view.showHistory && <NotificationHistory />}
        {!view.canRead && !view.canSend && (
          <div className="flex flex-col items-center gap-3 px-5 py-16 text-center" role="alert">
            <ShieldAlert className="size-6 text-muted-foreground" aria-hidden="true" />
            <h2 className="font-semibold">无通知管理权限</h2>
            <p className="text-sm text-muted-foreground">请联系超级管理员开通通知发送或查看权限。</p>
          </div>
        )}
      </div>
    </ManagementPage>
  );
}
