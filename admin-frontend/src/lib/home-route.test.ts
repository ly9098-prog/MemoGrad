import { afterEach, describe, expect, it, vi } from "vitest";
import Home from "@/app/page";

const request = new Headers();
vi.mock("next/headers", () => ({ headers: async () => request }));

vi.mock("next/navigation", () => ({
  redirect: (path: string) => { throw new Error(`redirect:${path}`); },
}));

describe("domain entry", () => {
  afterEach(() => vi.unstubAllEnvs());

  it.each([
    ["example.com", "/welcome"],
    ["localhost:3002", "/welcome"],
    ["ADMIN.example.com:3000", "/dashboard"],
    ["admin.example.com.other", "/welcome"],
  ])("routes %s to %s", async (host, destination) => {
    vi.stubEnv("ADMIN_WEB_HOST", "admin.example.com");
    request.set("host", host);
    await expect(Home({ searchParams: Promise.resolve({}) })).rejects.toThrow("redirect:" + destination);
  });

  it("uses the configured admin origin and preserves repeated query values", async () => {
    vi.stubEnv("ADMIN_WEB_HOST", undefined);
    vi.stubEnv("NEXT_PUBLIC_ADMIN_WEB_BASE_URL", "https://admin.example.com");
    request.set("host", "admin.example.com");
    const searchParams = Promise.resolve({ tag: ["a&b", "408"], empty: "" });
    await expect(Home({ searchParams })).rejects.toThrow("redirect:/dashboard?tag=a%26b&tag=408&empty=");
  });
});
