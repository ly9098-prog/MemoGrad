import type { AuthUser, LearnerUser } from "@/lib/api/types";
import { accountAvatar, accountName, identityDescription, providerLabel } from "@/lib/account-format";
import { groupedLoginIdentities } from "@/lib/auth/wechat-web";
import { formatChinaDate, formatChinaDateTime } from "@/lib/time";

export type ProfileDestination = {
  href: string;
  navigation: "anchor" | "client";
};

export type PersonalCenterIdentity = {
  name: string;
  email?: string | null;
  emailVerified: boolean;
  avatarUrl?: string | null;
  accountId: number;
  accountType: string;
  secondaryText: string;
  securityNote: string;
  detailsDescription: string;
  navigation: { details: ProfileDestination; security: ProfileDestination };
  emailAction: { label: string; target: ProfileDestination };
  loginMethods?: {
    items: { id: number; label: string; description: string; verified: boolean }[];
    manage: ProfileDestination;
  };
  username?: string;
  createdAt?: string;
  lastLogin?: string;
  active?: boolean;
};

export function adminIdentity(user: AuthUser, roleName?: string): PersonalCenterIdentity {
  const security: ProfileDestination = { href: "/profile#security", navigation: "anchor" };
  return {
    name: user.display_name || user.username,
    email: user.email,
    emailVerified: Boolean(user.email_verified),
    accountId: user.id,
    accountType: roleName || "管理员",
    secondaryText: user.email || user.username,
    securityNote: "管理账号的资料与登录验证。",
    detailsDescription: "更新显示名称，方便团队识别你。",
    navigation: { details: { href: "/profile#details", navigation: "anchor" }, security },
    emailAction: { label: user.email ? "管理邮箱" : "绑定邮箱", target: security },
    username: user.username,
    createdAt: user.created_at ? formatChinaDate(user.created_at) : undefined,
    lastLogin: user.last_login_at ? formatChinaDateTime(user.last_login_at) : undefined,
    active: user.is_active,
  };
}

export function learnerIdentity(user: LearnerUser): PersonalCenterIdentity {
  return {
    name: accountName(user.email, user.nickname, user.id),
    email: user.email,
    emailVerified: Boolean(user.email_verified),
    avatarUrl: accountAvatar(user.avatar_url),
    accountId: user.id,
    accountType: "学习账号",
    secondaryText: user.email || `用户 ${user.id}`,
    securityNote: "网页与小程序共享同一份学习记录。",
    detailsDescription: "头像和昵称同步到当前学习账号。",
    navigation: {
      details: { href: "/account", navigation: "client" },
      security: { href: "/account/settings", navigation: "client" },
    },
    emailAction: {
      label: user.email ? "更换邮箱" : "绑定邮箱",
      target: { href: "/account/settings?bind=email", navigation: "client" },
    },
    loginMethods: {
      items: groupedLoginIdentities(user.identities).map((item) => ({
        id: item.id,
        label: providerLabel(item.provider),
        description: identityDescription(item, user.email),
        verified: item.verified,
      })),
      manage: { href: "/account/settings", navigation: "client" },
    },
  };
}
