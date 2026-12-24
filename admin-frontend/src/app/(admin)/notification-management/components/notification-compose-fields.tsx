import { useId } from "react";
import { Link2, Radio, UsersRound } from "lucide-react";
import {
  codePointLength,
  NOTIFICATION_BODY_MAX,
  NOTIFICATION_TITLE_MAX,
} from "@/lib/notifications/compose";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import type { NotificationComposeDraft } from "./notification-compose-draft";
import { NotificationRecipientPicker } from "./notification-recipient-picker";

const audiences = [
  { value: "all", label: "全体用户", icon: Radio },
  { value: "selected", label: "指定用户", icon: UsersRound },
] as const;

type FieldProps = { draft: NotificationComposeDraft; disabled: boolean };

function AudienceSelector({ draft, disabled }: FieldProps) {
  const group = useId();
  return (
    <fieldset disabled={disabled} className="min-w-0">
      <legend className="mb-3 text-sm font-semibold">发送范围</legend>
      <div className="grid grid-cols-2 gap-2 sm:gap-3">
        {audiences.map(({ value, label, icon: Icon }) => (
          <label
            key={value}
            className="flex min-h-14 cursor-pointer items-center gap-2 rounded-xl border border-border px-3 text-sm font-medium transition-colors hover:border-primary/60 has-checked:border-primary has-checked:bg-[#eff7ff] has-checked:text-primary has-checked:shadow-[inset_0_0_0_0.5px_var(--primary)] has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-ring has-disabled:cursor-wait sm:gap-3 sm:px-4"
          >
            <Icon className="size-4 shrink-0 max-[360px]:hidden sm:size-5" aria-hidden="true" />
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
      {draft.audience === "all" ? (
        <p className="mt-2.5 text-xs leading-5 text-muted-foreground">所有正常用户均可查看，包括发送后新注册的用户。</p>
      ) : (
        <NotificationRecipientPicker
          selectedById={draft.selectedById}
          disabled={disabled}
          onChange={draft.setRecipients}
        />
      )}
    </fieldset>
  );
}

function CharacterCount({ value, limit }: { value: string; limit: number }) {
  const length = codePointLength(value);
  return (
    <span className="text-xs tabular-nums text-muted-foreground">
      <span className={length >= limit ? "font-semibold text-warning" : undefined}>{length}</span> / {limit}
    </span>
  );
}

export function NotificationComposeFields({ draft, disabled }: FieldProps) {
  const titleId = useId();
  const bodyId = useId();
  return (
    <div className="space-y-4 sm:space-y-6">
      <AudienceSelector draft={draft} disabled={disabled} />
      <div>
        <div className="mb-2.5 flex items-center justify-between">
          <label htmlFor={titleId} className="text-sm font-semibold">通知标题</label>
          <CharacterCount value={draft.title} limit={NOTIFICATION_TITLE_MAX} />
        </div>
        <Input
          id={titleId}
          required
          value={draft.title}
          disabled={disabled}
          placeholder="用一句话概括通知主题"
          onChange={(event) => draft.setTitle(event.target.value)}
          className="h-12 rounded-xl border-border px-4 placeholder:text-[#718597]"
        />
      </div>
      <div>
        <div className="mb-2.5 flex items-center justify-between">
          <label htmlFor={bodyId} className="text-sm font-semibold">通知正文</label>
          <CharacterCount value={draft.body} limit={NOTIFICATION_BODY_MAX} />
        </div>
        <Textarea
          id={bodyId}
          required
          rows={5}
          value={draft.body}
          disabled={disabled}
          placeholder="输入通知内容…"
          onChange={(event) => draft.setBody(event.target.value)}
          className="block min-h-36 rounded-xl border-border px-4 py-3 text-[15px] leading-7 placeholder:text-[#718597] sm:h-[clamp(180px,26dvh,320px)]"
        />
        <p className="mt-2.5 flex items-center gap-1.5 text-xs leading-5 text-muted-foreground">
          <Link2 className="size-4 shrink-0" aria-hidden="true" />
          支持纯文本和 HTTP / HTTPS 链接
        </p>
      </div>
    </div>
  );
}
