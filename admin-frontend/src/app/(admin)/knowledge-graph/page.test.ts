import { isValidElement } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import KnowledgeGraphPage from "./page";

const h = vi.hoisted(() => ({
  accessMode: "admin" as "admin" | "user" | null,
}));

vi.mock("@/lib/auth/auth-store", () => ({
  useAuthStore: (select: (state: { accessMode: "admin" | "user" | null }) => unknown) =>
    select({ accessMode: h.accessMode }),
}));

beforeEach(() => {
  h.accessMode = "admin";
});

describe("knowledge graph page auth scope", () => {
  it("uses the learner API scope and read-only mode for learners", () => {
    h.accessMode = "user";
    const element = KnowledgeGraphPage();
    expect(isValidElement<Record<string, unknown>>(element)).toBe(true);
    expect(element.props).toMatchObject({
      readOnly: true,
      apiBasePath: "/knowledge",
      apiScope: "user",
    });
  });

  it("keeps the Admin API scope for administrators", () => {
    const element = KnowledgeGraphPage();
    expect(isValidElement<Record<string, unknown>>(element)).toBe(true);
    expect(element.props).toMatchObject({
      readOnly: false,
      apiBasePath: "/knowledge",
      apiScope: "admin",
    });
  });
});
