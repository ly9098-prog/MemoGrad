import { ApiError } from "@/lib/api/errors";

export type ConsentFailureAction = "reaccept" | "refresh";

export function consentFailureAction(error: unknown): ConsentFailureAction | null {
  if (!(error instanceof ApiError)) return null;
  if (error.code === "REGISTRATION_CONSENT_REQUIRED") return "reaccept";
  if (error.code === "REGISTRATION_CONSENT_OUTDATED") return "refresh";
  return null;
}

export function consentFailureMessage(error: unknown): string | null {
  const action = consentFailureAction(error);
  if (action === "reaccept") return "请先阅读并同意用户协议和隐私政策";
  if (action === "refresh") {
    return "协议版本已更新，请刷新页面后重新阅读并同意；若仍无法登录请联系支持";
  }
  return null;
}

export function applyConsentFailure(
  error: unknown,
  resetAgreement: () => void,
  openConsentDialog: () => void,
): ConsentFailureAction | null {
  const action = consentFailureAction(error);
  if (!action) return null;
  resetAgreement();
  if (action === "reaccept") openConsentDialog();
  return action;
}
