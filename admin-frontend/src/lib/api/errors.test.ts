import { describe, expect, it } from "vitest";
import { ApiError, shouldRetryQuery } from "./errors";

describe("shouldRetryQuery", () => {
  it.each([400, 401, 403, 404, 409, 422])(
    "does not retry client status %s",
    (status) => {
      expect(shouldRetryQuery(0, new ApiError(status, "client error", null))).toBe(false);
    },
  );

  it.each([0, 408, 429, 500, 503])("retries transient status %s once", (status) => {
    const error = new ApiError(status, "transient error", null);
    expect(shouldRetryQuery(0, error)).toBe(true);
    expect(shouldRetryQuery(1, error)).toBe(false);
  });

  it("retries an unknown transport error once", () => {
    const error = new TypeError("network unavailable");
    expect(shouldRetryQuery(0, error)).toBe(true);
    expect(shouldRetryQuery(1, error)).toBe(false);
  });
});
