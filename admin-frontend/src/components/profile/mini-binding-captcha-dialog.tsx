"use client";

import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { SliderCaptcha } from "@/components/security/slider-captcha";
import styles from "./profile.module.css";

/** One protected-focus captcha presentation for both account domains. */
export function MiniBindingCaptchaDialog({ open, onOpenChange, scope, endpointBase, onVerified, onCloseAutoFocus }: {
  open: boolean; onOpenChange: (open: boolean) => void; scope: "admin" | "user";
  endpointBase: string; onVerified: (ticket: string) => void; onCloseAutoFocus?: (event: Event) => void;
}) {
  return <Dialog open={open} onOpenChange={onOpenChange}>
    <DialogContent className={styles.bindingCaptchaDialog} overlayClassName={styles.bindingCaptchaOverlay} showCloseButton={false} onCloseAutoFocus={onCloseAutoFocus}>
      <DialogTitle className="sr-only">完成安全验证</DialogTitle>
      <DialogDescription className="sr-only">拖动滑块完成验证，即可生成 5 分钟内有效的关联码。</DialogDescription>
      <SliderCaptcha purpose="bindmini" email="" scope={scope} endpointBase={endpointBase}
        onVerified={onVerified} onCancel={() => onOpenChange(false)} />
    </DialogContent>
  </Dialog>;
}
