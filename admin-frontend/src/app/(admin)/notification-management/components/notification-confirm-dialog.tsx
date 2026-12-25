import { CircleAlert, Clock3, Info, UsersRound } from "lucide-react";
import {
  channelUsesEmail,
  isAttemptCurrent,
  type NotificationSendAttempt,
} from "@/lib/notifications/compose";
import { audienceLabel } from "@/lib/notifications/text";
import { formatChinaDateTime } from "@/lib/time";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { NotificationContent } from "@/components/learner/notifications/notification-content";
import type { NotificationComposeDraft } from "./notification-compose-draft";

function ConfirmationDetails({
  draft,
  count,
  emailCount,
  editing,
}: {
  draft: NotificationComposeDraft;
  count: number;
  emailCount: number;
  editing: boolean;
}) {
  const { payload } = draft;
  const scheduledAt = payload.scheduled_at ?? null;
  const channel = payload.channel ?? "station";
  const usesEmail = channelUsesEmail(channel);
  return (
    <div className="space-y-4">
      <div className="rounded-xl bg-secondary/60 p-4">
        <div className="flex flex-wrap items-center justify-between gap-3 text-sm">
          <span className="flex items-center gap-2 font-medium">
            <UsersRound className="size-4 text-primary" aria-hidden="true" />
            {audienceLabel(payload.audience)}
            <span className="rounded-md bg-card px-2 py-0.5 text-[11px] font-medium text-primary shadow-[inset_0_0_0_1px_rgba(37,99,138,0.14)]">
              {channel === "station" ? "仅站内通知" : channel === "email" ? "仅邮件" : "站内通知 + 邮件"}
            </span>
          </span>
          <span className="text-xs text-muted-foreground">
            {channel === "email" ? (
              <>预计发送 <strong className="text-base text-primary">{emailCount.toLocaleString("zh-CN")}</strong> 封邮件</>
            ) : channel === "both" ? (
              <>预计触达 <strong className="text-base text-primary">{count.toLocaleString("zh-CN")}</strong> 人 · <strong className="text-primary">{emailCount.toLocaleString("zh-CN")}</strong> 封邮件</>
            ) : (
              <>预计触达 <strong className="text-base text-primary">{count.toLocaleString("zh-CN")}</strong> 人</>
            )}
          </span>
        </div>
        {channel === "email" ? (
          <p className="mt-2 text-xs leading-5 text-muted-foreground">仅发送给已验证邮箱用户；不会生成站内消息，发送后新注册用户不会补发邮件。</p>
        ) : payload.audience === "all" ? (
          <p className="mt-2 text-xs leading-5 text-muted-foreground">发送后新注册的正常用户也可查看。</p>
        ) : (
          <ul aria-label="收件人" className="mt-2 max-h-24 space-y-1 overflow-y-auto text-xs leading-5 text-muted-foreground">
            {payload.recipient_ids.map((id) => {
              const recipient = draft.selectedById[id];
              return (
                <li key={id} className="[overflow-wrap:anywhere]">
                  {recipient ? `${recipient.nickname || "用户"} · ID ${id} · ${recipient.identifier}` : `ID ${id}`}
                </li>
              );
            })}
          </ul>
        )}
      </div>
      {scheduledAt ? (
        <p className="flex items-center gap-2 rounded-xl border border-primary/20 bg-[#eff7ff] px-4 py-3 text-sm font-medium text-primary">
          <Clock3 className="size-4 shrink-0" aria-hidden="true" />
          {editing ? "计划发送时间更新为" : "计划发送时间"}：{formatChinaDateTime(scheduledAt)}
        </p>
      ) : null}
      {usesEmail ? (
        <p className="text-sm leading-6 text-muted-foreground">
          {channel === "email" ? "邮件发送：" : "同步邮件："}预计 <strong className="text-foreground">{emailCount}</strong> 位已验证邮箱用户。
          {channel === "email"
            ? "仅发送邮件，不会产生站内消息。"
            : "其他用户仅接收站内通知；新注册用户不会补发邮件。"}
        </p>
      ) : null}
      <div className="max-h-56 overflow-y-auto rounded-xl border border-border/60 bg-secondary/20 p-3">
        <p className="font-semibold leading-6">{payload.title}</p>
        <NotificationContent
          body={payload.body}
          content={payload.content}
          tone="compact"
          className="mt-2"
        />
      </div>
      <p className="flex items-start gap-2 border-t border-border pt-4 text-xs leading-5 text-warning-foreground">
        <Info className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
        {scheduledAt
          ? "人数以实际发送时的正常收件人为准。发送前可随时编辑或删除定时通知。"
          : "人数以发送时的实际收件人为准。发送后可在发送历史中撤回。"}
      </p>
    </div>
  );
}

export function NotificationConfirmDialog({
  open,
  draft,
  editing,
  attempt,
  sending,
  sendError,
  onCancel,
  onConfirm,
}: {
  open: boolean;
  draft: NotificationComposeDraft;
  editing: boolean;
  attempt: NotificationSendAttempt | null;
  sending: boolean;
  sendError: string | null;
  onCancel: () => void;
  onConfirm: () => void;
}) {
  const scheduled = Boolean(draft.payload.scheduled_at);
  const emailOnly = draft.payload.channel === "email";
  const title = editing
    ? "确认保存修改"
    : scheduled
      ? "确认定时发送"
      : emailOnly
        ? "确认发送邮件"
        : "确认发送通知";
  const confirmText = sendError
    ? "重试提交"
    : editing
      ? "保存修改"
      : scheduled
        ? "确认定时发送"
        : emailOnly
          ? "确认发送邮件"
          : "确认发送";
  return (
    <ConfirmDialog
      open={open}
      title={title}
      description={editing ? "请核对新的收件人、正文与发送时间。" : "请核对收件人和通知内容。"}
      confirmText={confirmText}
      cancelText="返回修改"
      loading={sending}
      confirmDisabled={!isAttemptCurrent(attempt, draft.payload)}
      onCancel={onCancel}
      onConfirm={onConfirm}
    >
      <ConfirmationDetails
        draft={draft}
        count={attempt?.recipientCount ?? 0}
        emailCount={attempt?.emailRecipientCount ?? 0}
        editing={editing}
      />
      {sendError && (
        <div role="alert" className="mt-3 flex items-start gap-2 rounded-xl bg-destructive-light px-3 py-2.5 text-xs leading-5 text-destructive">
          <CircleAlert className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
          <span>{sendError}</span>
        </div>
      )}
    </ConfirmDialog>
  );
}
