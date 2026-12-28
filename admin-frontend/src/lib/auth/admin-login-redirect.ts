import { safeInternalRedirect } from "@/lib/safe-redirect";

const DEFAULT_LOGIN_PATH = "/login";
let pendingLoginRedirect: string | null = null;

export function prepareAdminLoginRedirect(target: string) {
  pendingLoginRedirect = safeInternalRedirect(target, DEFAULT_LOGIN_PATH);
}

export function consumeAdminLoginRedirect(): string | null {
  const target = pendingLoginRedirect;
  pendingLoginRedirect = null;
  return target;
}

export function clearPendingAdminLoginRedirect() {
  pendingLoginRedirect = null;
}
