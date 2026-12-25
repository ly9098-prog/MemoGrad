import { useId } from "react";
import { Clock3, Image as ImageIcon, Radio, Send, UsersRound } from "lucide-react";
import {
  codePointLength,
  isScheduleModeLocked,
  NOTIFICATION_BODY_MAX,
  NOTIFICATION_TITLE_MAX,
  type NotificationImageUploadResult,
} from "@/lib/notifications/compose";
import { chinaDateString } from "@/lib/time";
import { Input } from "@/components/ui/input";
import { DatePicker } from "@/components/ui/date-picker";
import type { NotificationComposeDraft } from "./notification-compose-draft";
import { NotificationRichEditor } from "./notification-rich-editor";
import { NotificationRecipientPicker } from "./notification-recipient-picker";
import styles from "./notification-management.module.css";

const audiences = [
  { value: "all", label: "全体用户", icon: Radio },
  { value: "selected", label: "指定用户", icon: UsersRound },
] as const;

const scheduleModes = [
  { value: "now", label: "立即发送", icon: Send },
  { value: "scheduled", label: "定时发送", icon: Clock3 },
] as const;

type FieldProps = { draft: NotificationComposeDraft; disabled: boolean };

function CharacterCount({ value, limit }: { value: string; limit: number }) {
  const length = codePointLength(value);
  return (
    <span className="text-[12px] tabular-nums text-muted-foreground">
      <span className={length >= limit ? "font-semibold text-warning" : undefined}>
        {length}
      </span>{" "}
      / {limit}
    </span>
  );
}

function AudienceSelector({ draft, disabled }: FieldProps) {
  const group = useId();
  return (
    <fieldset disabled={disabled} className="min-w-0">
      <legend className="mb-2 text-[13px] font-semibold leading-5 text-foreground">发送范围</legend>
      <div className="grid grid-cols-2 gap-2">
        {audiences.map(({ value, label, icon: Icon }) => (
          <label
            key={value}
            className="flex min-h-12 cursor-pointer items-center gap-2 rounded-[10px] border border-border bg-card px-3 text-[13px] font-medium transition-[border-color,background-color,color] duration-200 ease-out hover:border-primary/45 has-checked:border-primary has-checked:bg-accent/60 has-checked:text-primary has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-ring has-disabled:cursor-wait has-disabled:opacity-60 sm:gap-2.5"
          >
            <Icon className="size-4 shrink-0 max-[360px]:hidden" aria-hidden="true" />
            {label}
            <input
              type="radio"
              name={group}
              checked={draft.audience === value}
              onChange={() => draft.setAudience(value)}
              value={value}
              className="ml-auto size-4 shrink-0 cursor-pointer appearance-none rounded-full border border-[#9cb1c4] bg-white checked:border-[5px] checked:border-primary"
            />
          </label>
        ))}
      </div>
      <div key={draft.audience} className={styles.reveal}>
        {draft.audience === "all" ? (
          <p className="mt-2 text-[12px] leading-5 text-muted-foreground">
            所有正常用户均可查看，包括发送后新注册的用户。
          </p>
        ) : (
          <NotificationRecipientPicker
            selectedById={draft.selectedById}
            disabled={disabled}
            onChange={draft.setRecipients}
          />
        )}
      </div>
    </fieldset>
  );
}

function ScheduleSelector({ draft, disabled, editing }: FieldProps & { editing: boolean }) {
  const group = useId();
  const inputId = useId();
  const hintId = useId();
  return (
    <fieldset disabled={disabled} className="min-w-0">
      <legend className="mb-2 text-[13px] font-semibold leading-5 text-foreground">发送时间</legend>
      <div className="grid grid-cols-2 gap-2">
        {scheduleModes.map(({ value, label, icon: Icon }) => {
          const locked = isScheduleModeLocked(value, editing);
          return (
            <label
              key={value}
              title={locked ? "编辑定时通知时不能改为立即发送，请退出编辑后新建通知" : undefined}
              className={
                "flex min-h-12 items-center gap-2 rounded-[10px] border border-border px-3 text-[13px] font-medium sm:gap-2.5 " +
                (locked
                  ? "cursor-not-allowed border-border/70 bg-secondary/30 text-muted-foreground opacity-60"
                  : "cursor-pointer bg-card transition-[border-color,background-color,color] duration-200 ease-out hover:border-primary/45 has-checked:border-primary has-checked:bg-accent/60 has-checked:text-primary has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-ring has-disabled:cursor-wait has-disabled:opacity-60")
              }
            >
              <Icon className="size-4 shrink-0 max-[360px]:hidden" aria-hidden="true" />
              {label}
              <input
                type="radio"
                name={group}
                checked={draft.scheduleMode === value}
                disabled={disabled || locked}
                onChange={() => {
                  if (!locked) draft.setScheduleMode(value);
                }}
                value={value}
                className="ml-auto size-4 shrink-0 cursor-pointer appearance-none rounded-full border border-[#9cb1c4] bg-white checked:border-[5px] checked:border-primary disabled:cursor-not-allowed"
              />
            </label>
          );
        })}
      </div>
      <div key={draft.scheduleMode} className={styles.reveal}>
        {draft.scheduleMode === "scheduled" ? (
          <div className="mt-2.5">
            <label htmlFor={inputId} className="mb-1.5 block text-[12px] font-medium text-muted-foreground">
              计划发送时间（北京时间）
            </label>
            <DatePicker
              id={inputId}
              mode="datetime"
              value={draft.scheduledAtInput}
              minDate={chinaDateString(0)}
              disabled={disabled}
              describedBy={hintId}
              ariaLabel="计划发送时间（北京时间）"
              timeZoneLabel="北京时间"
              onChange={draft.setScheduledAtInput}
            />
            <p id={hintId} className="mt-2 text-[12px] leading-5 text-muted-foreground">
              {editing
                ? "按北京时间发送。编辑仅支持调整计划时间，如需立即发送请退出编辑后新建通知。"
                : "按北京时间发送。系统约每 30 秒检查一次到期通知，实际发送可能略有延迟；发送前可随时编辑或删除。"}
            </p>
          </div>
        ) : (
          <p className="mt-2 text-[12px] leading-5 text-muted-foreground">
            确认后立即发送；已发送通知可在发送历史中撤回。
          </p>
        )}
      </div>
    </fieldset>
  );
}

export function NotificationContentFields({
  draft,
  disabled,
  uploadingImage,
  onUploadImage,
}: FieldProps & {
  uploadingImage: boolean;
  onUploadImage: (file: File) => Promise<NotificationImageUploadResult | null>;
}) {
  const titleId = useId();
  return (
    <div className={styles.contentFields}>
      <div>
        <div className="mb-2 flex items-center justify-between gap-3">
          <label htmlFor={titleId} className="text-[13px] font-semibold leading-5 text-foreground">通知标题</label>
          <CharacterCount value={draft.title} limit={NOTIFICATION_TITLE_MAX} />
        </div>
        <Input
          id={titleId}
          required
          value={draft.title}
          disabled={disabled}
          placeholder="用一句话概括通知主题"
          onChange={(event) => draft.setTitle(event.target.value)}
          className="h-11 rounded-[10px] border-border px-3.5 placeholder:text-[#718597]"
        />
      </div>
      <div className={styles.contentBodyField}>
        <div className="mb-2 flex items-center justify-between gap-3">
          <span className="text-[13px] font-semibold leading-5 text-foreground">通知正文</span>
          <CharacterCount value={draft.body} limit={NOTIFICATION_BODY_MAX} />
        </div>
        <NotificationRichEditor
          value={draft.content}
          disabled={disabled}
          uploading={uploadingImage}
          onChange={draft.setContent}
          onUploadImage={onUploadImage}
        />
        <p className="mt-2 flex items-start gap-1.5 text-[12px] leading-5 text-muted-foreground">
          <ImageIcon className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
          <span>支持标题、加粗、列表、引用与图片（单张不超过 5MB），网址会自动识别为链接</span>
        </p>
      </div>
    </div>
  );
}

export function NotificationDeliveryFields({
  draft,
  disabled,
  editing,
}: FieldProps & { editing: boolean }) {
  return (
    <div className="space-y-5">
      <AudienceSelector draft={draft} disabled={disabled} />
      <ScheduleSelector draft={draft} disabled={disabled} editing={editing} />
    </div>
  );
}
