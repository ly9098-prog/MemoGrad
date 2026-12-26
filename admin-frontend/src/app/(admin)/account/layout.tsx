"use client";

import { usePathname, useRouter } from "next/navigation";
import { type ReactNode, useEffect } from "react";
import { PersonalCenter } from "@/components/profile/personal-center";
import { learnerIdentity } from "@/components/profile/personal-center-model";
import { useAuthStore } from "@/lib/auth/auth-store";

export default function AccountLayout({ children }: { children: ReactNode }) {
  const user = useAuthStore((state) => state.learnerUser);
  const accessMode = useAuthStore((state) => state.accessMode);
  const pathname = usePathname();
  const router = useRouter();

  useEffect(() => {
    if (accessMode === "admin") router.replace("/profile");
  }, [accessMode, router]);

  if (accessMode === "admin" || !user) return null;
  return (
    <PersonalCenter
      identity={learnerIdentity(user)}
      active={pathname.startsWith("/account/settings") ? "security" : "details"}
    >
      {children}
    </PersonalCenter>
  );
}
