import { afterEach, describe, expect, it, vi } from "vitest";
import { learnerBlob, learnerGet, learnerPost } from "./api";

describe("learner api wrapper", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("always requests the user scope", async () => {
    const fetch = vi
      .spyOn(globalThis, "fetch")
      .mockImplementation(async () => Response.json({ ok: true }));

    await learnerGet("/practice/questions", {
      subject_id: 2,
      count: 5,
      include_descendants: 1,
      empty: undefined,
    });

    expect(fetch).toHaveBeenCalledTimes(1);
    const [url, init] = fetch.mock.calls[0];
    expect(url).toBe(
      "/api/v1/practice/questions?subject_id=2&count=5&include_descendants=1",
    );
    expect(init).toMatchObject({ credentials: "include" });
  });

  it("posts JSON through the user scope", async () => {
    const fetch = vi
      .spyOn(globalThis, "fetch")
      .mockImplementation(async () => Response.json({ ok: true }));

    await learnerPost("/practice/batch-submit", { batch_token: "token" });

    const [url, init] = fetch.mock.calls[0];
    expect(url).toBe("/api/v1/practice/batch-submit");
    expect(init).toMatchObject({
      method: "POST",
      body: JSON.stringify({ batch_token: "token" }),
      credentials: "include",
    });
  });

  it("does not leak admin paths", async () => {
    const fetch = vi
      .spyOn(globalThis, "fetch")
      .mockImplementation(async () => Response.json({ ok: true }));

    await learnerGet("/wrong-questions");

    expect(String(fetch.mock.calls[0][0])).toMatch(/^\/api\/v1\//);
    expect(String(fetch.mock.calls[0][0])).not.toContain("/api/admin/");
  });

  it("downloads authenticated blobs from the user scope", async () => {
    const fetch = vi.spyOn(globalThis, "fetch").mockImplementation(
      async () =>
        new Response(new Blob(["pdf"]), {
          headers: {
            "Content-Type": "application/pdf",
            "Content-Disposition": "attachment; filename*=UTF-8''%E9%94%99%E9%A2%98.pdf",
          },
        }),
    );

    const result = await learnerBlob("/exports/9/file", {
      signal: new AbortController().signal,
    });

    const [url, init] = fetch.mock.calls[0];
    expect(url).toBe("/api/v1/exports/9/file");
    expect(init).toMatchObject({ credentials: "include" });
    expect(result.filename).toBe("错题.pdf");
    expect(result.mediaType).toBe("application/pdf");
  });
});
