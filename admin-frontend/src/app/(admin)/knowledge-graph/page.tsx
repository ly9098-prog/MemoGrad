"use client";

import "./knowledge-graph.css";
import KnowledgeGraphWorkspace from "./graph-workspace";
import { useAuthStore } from "@/lib/auth/auth-store";

export default function KnowledgeGraphPage() {
  const accessMode = useAuthStore((state) => state.accessMode);
  const isLearner = accessMode === "user";
  return (
    <KnowledgeGraphWorkspace
      readOnly={isLearner}
      apiBasePath="/knowledge"
      apiScope={isLearner ? "user" : "admin"}
    />
  );
}
