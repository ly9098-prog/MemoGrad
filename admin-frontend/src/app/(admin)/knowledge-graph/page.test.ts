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

describe("knowledge graph page access contract", () => {
  it("keeps learners read-only without switching to the user API scope", () => {
    h.accessMode = "user";
    const element = KnowledgeGraphPage();
    expect(isValidElement<Record<string, unknown>>(element)).toBe(true);
    expect(element.props).toEqual({
      readOnly: true,
      apiBasePath: "/knowledge",
    });
  });

  it("keeps administrators read-write on the shared Admin API path", () => {
    const element = KnowledgeGraphPage();
    expect(isValidElement<Record<string, unknown>>(element)).toBe(true);
    expect(element.props).toEqual({
      readOnly: false,
      apiBasePath: "/knowledge",
    });
  });
});
