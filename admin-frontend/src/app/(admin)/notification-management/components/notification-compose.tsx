import { Info, LoaderCircle, Send } from "lucide-react";
import { validateComposePayload } from "@/lib/notifications/compose";
import { Button } from "@/components/ui/button";
import { MessageToast } from "@/components/ui/message-toast";
import { NotificationComposeFields } from "./notification-compose-fields";
import type { useNotificationComposeFlow } from "./notification-compose-flow";
import { NotificationConfirmDialog } from "./notification-confirm-dialog";
import { NotificationPreview } from "./notification-preview";
import { NotificationEmailOption } from "./notification-email-option";

export function NotificationCompose({ flow }: { flow: ReturnType<typeof useNotificationComposeFlow> }) {
  const { draft } = flow;
  const validationError = validateComposePayload(draft.payload);
  const busy = flow.isPreviewing || flow.isSending;

  return (
    <>
      <div className="grid grid-cols-1 min-[920px]:grid-cols-[minmax(0,1.5fr)_minmax(350px,1fr)] min-[920px]:grid-rows-[1fr_auto]">
        <div className="min-w-0 p-4 pb-0 sm:p-7 sm:pb-0 xl:p-9 xl:pb-0">
          <NotificationComposeFields draft={draft} disabled={busy} />
          <NotificationEmailOption draft={draft} disabled={busy} />
        </div>
        <NotificationPreview payload={draft.payload} />
        <div className="p-4 pt-0 sm:p-7 sm:pt-0 xl:p-9 xl:pt-0">
          <div className="mt-4 flex flex-col gap-3 border-t border-border/80 pt-4 sm:mt-6 sm:flex-row sm:items-center sm:justify-between sm:pt-5">
            <p className="flex items-center gap-2 text-xs leading-5 text-muted-foreground">
              <Info className="size-4 shrink-0" aria-hidden="true" />
              发送后无法修改或撤回
            </p>
            <Button
              type="button"
              disabled={busy}
              aria-busy={busy}
              onClick={() => flow.startPreview(draft.payload, validationError)}
              className="h-11 gap-2 px-5 text-sm! font-semibold!"
            >
              {busy ? <LoaderCircle className="size-4 motion-safe:animate-spin" aria-hidden="true" /> : <Send className="size-4" aria-hidden="true" />}
              {flow.isPreviewing ? "正在核对人数…" : "预览并确认发送"}
            </Button>
          </div>
        </div>
      </div>
      <NotificationConfirmDialog
        open={flow.dialogOpen}
        draft={draft}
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
