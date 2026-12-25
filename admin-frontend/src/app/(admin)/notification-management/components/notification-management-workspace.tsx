"use client";

import { useId, useState } from "react";
import { History, PenLine, ShieldAlert } from "lucide-react";
import { useAuthStore } from "@/lib/auth/auth-store";
import { resolveNotificationView } from "@/lib/notifications/compose";
import { ManagementPage } from "@/components/admin/management-ui";
import { NotificationCompose } from "./notification-compose";
import { useNotificationComposeFlow } from "./notification-compose-flow";
import { NotificationHistory } from "./notification-history";
import { SmoothHeightPanel } from "./smooth-height-panel";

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
      className="inline-flex shrink-0 rounded-[12px] border border-border/80 bg-secondary/65 p-1"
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
          className="inline-flex h-9 flex-1 items-center justify-center gap-2 rounded-[9px] px-4 text-sm! font-medium! whitespace-nowrap text-muted-foreground transition-[background-color,color,box-shadow] duration-200 ease-out focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring disabled:opacity-60 aria-selected:bg-card aria-selected:font-semibold! aria-selected:text-primary aria-selected:shadow-[0_1px_2px_rgba(31,72,100,0.08)] motion-reduce:transition-none"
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
  const [editingId, setEditingId] = useState<number | null>(null);
  const view = resolveNotificationView(permissions, tab);
  const panelId = useId();
  const panelKey = view.showCompose ? "compose" : view.showHistory ? "history" : "empty";
  const flow = useNotificationComposeFlow({
    editingId,
    onCompleted: () => {
      setEditingId(null);
      setTab("history");
    },
  });

  function changeTab(next: NotificationTab) {
    if (editingId !== null && next !== "compose") {
      setEditingId(null);
      flow.resetDraft();
    }
    setTab(next);
  }

  function cancelEdit() {
    setEditingId(null);
    flow.resetDraft();
    setTab("history");
  }

  return (
    <ManagementPage className="space-y-5 pb-0 sm:space-y-6">
      <header className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-[26px] font-semibold leading-[1.2] tracking-[-0.03em] sm:text-[28px]">通知管理</h1>
          <p className="mt-1 text-[13px] leading-5 text-muted-foreground">
            {view.showCompose
              ? "发送站内通知或邮件，支持定时发送与富文本"
              : "查看通知记录，管理定时与已发送通知"}
          </p>
        </div>
        {view.showTabs && (
          <NotificationManagementTabs
            active={view.activeTab}
            onChange={changeTab}
            busy={flow.isPreviewing || flow.isSending || flow.editLoading || flow.isUploadingImage}
            panelId={panelId}
          />
        )}
      </header>
      <SmoothHeightPanel
        id={panelId}
        role={view.showTabs ? "tabpanel" : undefined}
        ariaLabelledBy={view.showTabs ? panelId + view.activeTab : undefined}
        contentKey={panelKey}
      >
        {view.showCompose && <NotificationCompose flow={flow} onCancelEdit={cancelEdit} />}
        {view.showHistory && (
          <NotificationHistory
            canSend={view.canSend}
            onEdit={(notification) => {
              setEditingId(notification.id);
              setTab("compose");
            }}
          />
        )}
        {!view.canRead && !view.canSend && (
          <div className="flex flex-col items-center gap-3 px-5 py-14 text-center" role="alert">
            <ShieldAlert className="size-6 text-muted-foreground" aria-hidden="true" />
            <h2 className="font-semibold">无通知管理权限</h2>
            <p className="text-sm text-muted-foreground">请联系超级管理员开通通知发送或查看权限。</p>
          </div>
        )}
      </SmoothHeightPanel>
    </ManagementPage>
  );
}
