"use client";

import { useId, useState, type ComponentProps } from "react";
import { Check, Circle, Eye, EyeOff } from "lucide-react";
import { Input } from "@/components/ui/input";
import { checkPassword } from "@/lib/admin-user-utils";
import { BCRYPT_MAX_PASSWORD_BYTES, userPasswordRequirements, utf8ByteLength } from "@/lib/auth/user-credentials";
import styles from "./credential-field.module.css";

type Props = Omit<ComponentProps<typeof Input>, "type" | "value"> & {
  label: string;
  value: string;
  showRequirements?: boolean;
  policy?: "user" | "admin";
};

export function CredentialField({ label, value, showRequirements = false, policy = "admin", id, disabled, ...props }: Props) {
  const generatedId = useId();
  const inputId = id ?? generatedId;
  const hintId = `${inputId}-requirements`;
  const [visible, setVisible] = useState(false);
  const requirements = policy === "user" ? userPasswordRequirements(value) : (() => {
    const checks = checkPassword(value);
    return [
      { label: "至少 12 位", met: checks.length },
      { label: "大写字母", met: checks.uppercase },
      { label: "小写字母", met: checks.lowercase },
      { label: "数字", met: checks.digit },
      { label: `不超过 ${BCRYPT_MAX_PASSWORD_BYTES} 字节`, met: Boolean(value) && utf8ByteLength(value) <= BCRYPT_MAX_PASSWORD_BYTES },
    ];
  })();
  return (
    <div className={styles.field}>
      <label htmlFor={inputId}>{label}</label>
      <div className={styles.control}>
        <Input {...props} id={inputId} type={visible ? "text" : "password"} value={value} disabled={disabled}
          aria-describedby={[props["aria-describedby"], showRequirements ? hintId : undefined].filter(Boolean).join(" ") || undefined} />
        <button type="button" className={styles.reveal} disabled={disabled} aria-controls={inputId} aria-pressed={visible}
          aria-label={`${visible ? "隐藏" : "显示"}${label}`} onClick={() => setVisible((current) => !current)}>
          {visible ? <EyeOff size={18} aria-hidden /> : <Eye size={18} aria-hidden />}
        </button>
      </div>
      {showRequirements ? (
        <div id={hintId}>
          <p className={styles.hint}>只需输入一次，可点击右侧图标核对。</p>
          <ul className={styles.requirements} aria-label="密码要求">
            {requirements.map((requirement) => <li key={requirement.label} data-met={requirement.met}>
              {requirement.met ? <Check size={13} aria-hidden /> : <Circle size={11} aria-hidden />}
              <span>{requirement.label}{requirement.met ? <span className="sr-only">，已满足</span> : null}</span>
            </li>)}
          </ul>
        </div>
      ) : null}
    </div>
  );
}
