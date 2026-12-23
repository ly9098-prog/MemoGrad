"use client";

import dynamic from "next/dynamic";
import { useAuthStore } from "@/lib/auth/auth-store";

const LearnerDashboard = dynamic(() => import("@/components/learner/dashboard/learner-dashboard").then((module) => module.LearnerDashboard));
const AdminDashboard = dynamic(() => import("./components/admin-dashboard"));

export default function DashboardPage() {
  const accessMode = useAuthStore((state) => state.accessMode);
  if (!accessMode) return <p role="status" className="p-8 text-sm text-muted-foreground">正在加载工作台…</p>;
  return accessMode === "user" ? <LearnerDashboard /> : <AdminDashboard />;
}
