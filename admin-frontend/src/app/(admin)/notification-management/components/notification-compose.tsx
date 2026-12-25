import { Info, LoaderCircle, PenLine, Send } from "lucide-react";
import { validateComposePayload } from "@/lib/notifications/compose";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { MessageToast } from "@/components/ui/message-toast";
import { NotificationContentFields, NotificationDeliveryFields } from "./notification-compose-fields";
import type { useNotificationComposeFlow } from "./notification-compose-flow";
import { NotificationConfirmDialog } from "./notification-confirm-dialog";
import { NotificationChannelOption } from "./notification-channel-option";
import { NotificationPreview } from "./notification-preview";
import styles from "./notification-management.module.css";

function ComposeLoading() {
  return (
    <div role="status" aria-label="正在加载定时通知" className="space-y-5 motion-safe:animate-pulse motion-reduce:animate-none">
      <div className="space-y-2">
        <div className="h-4 w-20 rounded bg-secondary" />
        <div className="h-11 rounded-[10px] bg-secondary/80" />
      </div>
      <div className="space-y-2">
        <div className="flex items-center justify-between">
          <div className="h-4 w-20 rounded bg-secondary" />
          <div className="h-3 w-12 rounded bg-secondary/70" />
        </div>
        <div className="h-[clamp(232px,28dvh,300px)] rounded-[12px] bg-secondary/70" />
      </div>
    </div>
  );
}

function SettingsLoading() {
  return (
    <div aria-hidden="true" className="space-y-5 motion-safe:animate-pulse motion-reduce:animate-none">
      {[0, 1, 2].map((item) => (
        <div key={item} className="space-y-2">
          <div className="h-4 w-16 rounded bg-secondary" />
          <div className="grid grid-cols-2 gap-2">
            <div className="h-12 rounded-[10px] bg-secondary/85" />
            <div className="h-12 rounded-[10px] bg-secondary/65" />
          </div>
          <div className="h-3 w-3/4 rounded bg-secondary/70" />
        </div>
      ))}
    </div>
  );
}

export function NotificationCompose({
  flow,
  onCancelEdit,
}: {
  flow: ReturnType<typeof useNotificationComposeFlow>;
  onCancelEdit?: () => void;
}) {
  const { draft } = flow;
  const editing = flow.editingId !== null;
  const validationError = draft.scheduleError ?? validateComposePayload(draft.payload);
  const formDisabled = flow.isPreviewing || flow.isSending || flow.editLoading;
  const busy = formDisabled || flow.isUploadingImage;
  const submitLabel = editing
    ? "预览并保存修改"
    : draft.scheduleMode === "scheduled"
      ? "预览并确认定时"
      : "预览并确认发送";

  return (
    <>
      <div className={styles.composeGrid}>
        <section aria-label="通知内容" className={styles.contentPane}>
          {editing ? (
            <div
              className={cn(
                styles.reveal,
                "mb-4 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs",
              )}
            >
              <span className="inline-flex items-center gap-1.5 font-medium text-primary">
                <PenLine className="size-3.5 shrink-0" aria-hidden="true" />
                正在编辑定时通知 #{flow.editingId}
              </span>
              <span className="h-3 w-px bg-border" aria-hidden="true" />
              <button
                type="button"
                onClick={onCancelEdit}
                disabled={busy}
                className="rounded-md text-xs! font-medium text-muted-foreground underline decoration-border underline-offset-4 transition-colors hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring disabled:pointer-events-none disabled:opacity-50"
              >
                退出编辑
              </button>
            </div>
          ) : null}
          {flow.editError ? (
            <p
              role="alert"
              className={cn(
                styles.reveal,
                "mb-4 rounded-[12px] bg-destructive-light px-3.5 py-2.5 text-[13px] leading-5 text-destructive",
              )}
            >
              定时通知加载失败：{flow.editError}
            </p>
          ) : null}
          {flow.editLoading ? (
            <ComposeLoading />
          ) : (
            <NotificationContentFields
              draft={draft}
              disabled={formDisabled}
              uploadingImage={flow.isUploadingImage}
              onUploadImage={flow.uploadImage}
            />
          )}
        </section>

        <section aria-label="发送设置" className={styles.settingsPane}>
          {flow.editLoading ? (
            <SettingsLoading />
          ) : (
            <div className="space-y-5">
              <NotificationDeliveryFields
                draft={draft}
                disabled={formDisabled}
                editing={editing}
              />
              <NotificationChannelOption draft={draft} disabled={formDisabled} />
            </div>
          )}
        </section>

        <NotificationPreview payload={draft.payload} />

        <footer className={styles.footerPane}>
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <p className="flex items-start gap-2 text-[12px] leading-5 text-muted-foreground sm:items-center">
              <Info className="mt-0.5 size-4 shrink-0 sm:mt-0" aria-hidden="true" />
              <span>
                {editing
                  ? "保存后按新的计划时间发送"
                  : draft.scheduleMode === "scheduled"
                    ? "计划发送前可编辑或删除"
                    : "已发送通知可在历史中撤回"}
              </span>
            </p>
            <Button
              type="button"
              disabled={busy || flow.editLoading || Boolean(flow.editError)}
              aria-busy={busy}
              onClick={() => flow.startPreview(draft.payload, validationError)}
              className="h-11 w-full gap-2 rounded-[10px] px-5 text-sm! font-semibold! sm:w-auto"
            >
              {busy ? (
                <LoaderCircle className="size-4 motion-safe:animate-spin" aria-hidden="true" />
              ) : (
                <Send className="size-4" aria-hidden="true" />
              )}
              {flow.isPreviewing
                ? "正在核对人数…"
                : flow.isUploadingImage
                  ? "正在上传图片…"
                  : submitLabel}
            </Button>
          </div>
        </footer>
      </div>
      <NotificationConfirmDialog
        open={flow.dialogOpen}
        draft={draft}
        editing={editing}
        attempt={flow.attempt}
        sending={flow.isSending}
        sendError={flow.sendError}
        onCancel={flow.cancelConfirm}
        onConfirm={flow.startSend}
      />
      <MessageToast
        message={flow.toast?.message ?? null}
        tone={flow.toast?.tone}
        onClose={() => flow.setToast(null)}
      />
    </>
  );
}
