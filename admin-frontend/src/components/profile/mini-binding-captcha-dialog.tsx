"use client";

import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { SliderCaptcha } from "@/components/security/slider-captcha";
import styles from "./profile.module.css";

/** One protected-focus captcha presentation for both account domains. */
export function MiniBindingCaptchaDialog({ open, onOpenChange, scope, endpointBase, onVerified, onCloseAutoFocus, purpose = "bindmini", description = "拖动滑块完成验证后，自动继续当前操作。" }: {
  open: boolean; onOpenChange: (open: boolean) => void; scope: "admin" | "user";
  purpose?: "bindmini" | "account"; description?: string;
  endpointBase: string; onVerified: (ticket: string) => void; onCloseAutoFocus?: (event: Event) => void;
}) {
  return <Dialog open={open} onOpenChange={onOpenChange}>
    <DialogContent className={styles.bindingCaptchaDialog} overlayClassName={styles.bindingCaptchaOverlay} showCloseButton={false} onCloseAutoFocus={onCloseAutoFocus}>
      <DialogTitle className="sr-only">完成安全验证</DialogTitle>
      <DialogDescription className="sr-only">{description}</DialogDescription>
      <SliderCaptcha purpose={purpose} email="" scope={scope} endpointBase={endpointBase}
        onVerified={onVerified} onCancel={() => onOpenChange(false)} />
    </DialogContent>
  </Dialog>;
}
