import { CircleAlert, Info, UsersRound } from "lucide-react";
import { isAttemptCurrent, type NotificationSendAttempt } from "@/lib/notifications/compose";
import { audienceLabel } from "@/lib/notifications/text";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import type { NotificationComposeDraft } from "./notification-compose-draft";

function ConfirmationDetails({ draft, count, emailCount }: { draft: NotificationComposeDraft; count: number; emailCount: number }) {
  const { payload } = draft;
  return (
    <div className="space-y-4">
      <div className="rounded-xl bg-secondary/60 p-4">
        <div className="flex items-center justify-between gap-3 text-sm">
          <span className="flex items-center gap-2 font-medium">
            <UsersRound className="size-4 text-primary" aria-hidden="true" />
            {audienceLabel(payload.audience)}
          </span>
          <span className="text-xs text-muted-foreground">预计触达 <strong className="text-base text-primary">{count.toLocaleString("zh-CN")}</strong> 人</span>
        </div>
        {payload.audience === "all" ? (
          <p className="mt-2 text-xs leading-5 text-muted-foreground">发送后新注册的正常用户也可查看。</p>
        ) : (
          <ul aria-label="收件人" className="mt-2 max-h-24 space-y-1 overflow-y-auto text-xs leading-5 text-muted-foreground">
            {payload.recipient_ids.map((id) => {
              const recipient = draft.selectedById[id];
              return <li key={id} className="[overflow-wrap:anywhere]">{recipient.nickname || "用户"} · ID {id} · {recipient.identifier}</li>;
            })}
          </ul>
        )}
      </div>
      {payload.send_email ? <p className="text-sm leading-6 text-muted-foreground">
        同步邮件：预计 <strong className="text-foreground">{emailCount}</strong> 位已验证邮箱用户。
        其他用户仅接收站内通知；新注册用户不会补发邮件。
      </p> : null}
      <div className="max-h-56 overflow-y-auto [overflow-wrap:anywhere]">
        <p className="font-semibold leading-6">{payload.title}</p>
        <p className="mt-2 text-sm leading-6 whitespace-pre-wrap text-muted-foreground">{payload.body}</p>
      </div>
      <p className="flex items-start gap-2 border-t border-border pt-4 text-xs leading-5 text-warning-foreground">
        <Info className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
        以发送时的实际人数为准。发送后无法修改或撤回。
      </p>
    </div>
  );
}

export function NotificationConfirmDialog({
  open, draft, attempt, sending, sendError, onCancel, onConfirm,
}: {
  open: boolean;
  draft: NotificationComposeDraft;
  attempt: NotificationSendAttempt | null;
  sending: boolean;
  sendError: string | null;
  onCancel: () => void;
  onConfirm: () => void;
}) {
  return (
    <ConfirmDialog
      open={open}
      title="确认发送通知"
      description="请核对收件人和通知内容。"
      confirmText={sendError ? "重试发送" : "确认发送"}
      cancelText="返回修改"
      loading={sending}
      confirmDisabled={!isAttemptCurrent(attempt, draft.payload)}
      onCancel={onCancel}
      onConfirm={onConfirm}
    >
      <ConfirmationDetails draft={draft} count={attempt?.recipientCount ?? 0} emailCount={attempt?.emailRecipientCount ?? 0} />
      {sendError && (
        <div role="alert" className="mt-3 flex items-start gap-2 rounded-xl bg-destructive-light px-3 py-2.5 text-xs leading-5 text-destructive">
          <CircleAlert className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
          <span>{sendError}</span>
        </div>
      )}
    </ConfirmDialog>
  );
}
