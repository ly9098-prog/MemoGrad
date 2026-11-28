import { useEffect, useState } from "react";
import { apiRequest } from "@/lib/api/client";
import type { UserIdentity } from "@/lib/api/types";

export const WECHAT_AUTH_ERRORS: Record<string, string> = {
  wechat_cancelled: "已取消微信授权，可以重新发起。",
  wechat_failed: "微信授权未完成，请重试或使用其他登录方式。",
  wechat_not_linked: "请先在小程序使用微信重新登录一次，再返回网页使用微信登录。",
  wechat_identity_conflict: "该微信已有其他学习账号。请退出当前账号后使用微信登录原账号；两个账号的学习记录不会自动合并。",
  wechat_verification_failed: "请使用当前账号已绑定的微信完成安全验证。",
};

export function isWechatIdentity(identity: Pick<UserIdentity, "provider">) {
  return identity.provider === "wechat" || identity.provider === "wechat_web";
}

// The two channels prove the same WeChat account and are unlinked together.
export function groupedLoginIdentities(identities: UserIdentity[]) {
  const wechat = identities.find((identity) => identity.provider === "wechat_web")
    ?? identities.find(isWechatIdentity);
  return identities.filter((identity) => !isWechatIdentity(identity) || identity === wechat);
}

export function useWechatWebEnabled(active = true) {
  const [enabled, setEnabled] = useState(false);
  useEffect(() => {
    if (!active) return;
    let mounted = true;
    void apiRequest<{ enabled: boolean }>("/auth/wechat/capabilities", {
      scope: "user", skipRefresh: true,
    }).then((result) => {
      if (mounted) setEnabled(result.enabled === true);
    }).catch(() => {
      // Other login methods remain available when capability detection fails.
    });
    return () => { mounted = false; };
  }, [active]);
  return enabled && active;
}
