import type { UserSecurityEvent } from "@/lib/api/types";

const REASONS: Record<string, { label: string; description: string }> = {
  cookie_missing: {
    label: "未携带刷新 Cookie",
    description: "请求没有携带刷新 Cookie。历史记录可能来自首次访问、退出登录或 Cookie 未被浏览器携带；仅凭此事件无法判定登录故障。若登录后刷新即掉线，请检查 Cookie 写入及请求域名、路径与 HTTPS。",
  },
  token_invalid: {
    label: "刷新凭据无效或过期",
    description: "浏览器携带了刷新凭据，但服务端校验未通过。请重新登录；反复出现时结合请求关联和登录记录排查。",
  },
  user_missing: { label: "会话对应用户不存在", description: "刷新会话对应的用户已不存在，无法恢复登录。" },
  account_unavailable: { label: "账号不可用", description: "账号当前不可用，会话已被拒绝。请核对账号状态及相关管理操作。" },
  token_reused: { label: "刷新凭据已被使用", description: "刷新凭据已被轮换或消费。并发续期也可能触发，请结合多标签页操作、时间和请求关联排查。" },
  session_invalidated: { label: "会话在续期期间失效", description: "续期期间账号的会话版本发生变化，服务端已拒绝签发新会话，请重新登录。" },
};

export function sessionRefreshReason(event: Pick<UserSecurityEvent, "action" | "reason_code">) {
  return event.action === "user.session.refresh_failed" && event.reason_code
    ? REASONS[event.reason_code] ?? null
    : null;
}
