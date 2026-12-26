"use client";

import { AccountSettingsContent } from "@/components/profile/account-settings-view";
import { useAccountSettingsController } from "@/components/profile/use-account-settings-controller";

export default function AccountSettingsPage() {
  const controller = useAccountSettingsController();
  return controller ? <AccountSettingsContent {...controller} /> : null;
}
