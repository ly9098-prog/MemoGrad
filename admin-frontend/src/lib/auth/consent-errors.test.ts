import { describe, expect, it, vi } from "vitest";
import { ApiError } from "@/lib/api/errors";
import {
  applyConsentFailure,
  consentFailureAction,
  consentFailureMessage,
} from "@/lib/auth/consent-errors";

function apiError(status: number, code: string) {
  return new ApiError(status, "backend detail", {
    code,
    requestId: "req_consent",
    traceId: "tr_consent",
    retryable: false,
  });
}

describe("learner consent failure handling", () => {
  it("requires re-consent when accepted_terms is missing", () => {
    const error = apiError(422, "REGISTRATION_CONSENT_REQUIRED");
    expect(consentFailureAction(error)).toBe("reaccept");
    expect(consentFailureMessage(error)).toBe("请先阅读并同意用户协议和隐私政策");
  });

  it("asks the web client to refresh when the agreement version is outdated", () => {
    const error = apiError(422, "REGISTRATION_CONSENT_OUTDATED");
    expect(consentFailureAction(error)).toBe("refresh");
    expect(consentFailureMessage(error)).toBe(
      "协议版本已更新，请刷新页面后重新阅读并同意；若仍无法登录请联系支持",
    );
  });

  it("clears agreement without reopening the stale dialog when outdated", () => {
    const resetAgreement = vi.fn();
    const openConsentDialog = vi.fn();
    const action = applyConsentFailure(
      apiError(422, "REGISTRATION_CONSENT_OUTDATED"),
      resetAgreement,
      openConsentDialog,
    );
    expect(action).toBe("refresh");
    expect(resetAgreement).toHaveBeenCalledTimes(1);
    expect(openConsentDialog).not.toHaveBeenCalled();
  });

  it("clears agreement and reopens consent when acceptance is missing", () => {
    const resetAgreement = vi.fn();
    const openConsentDialog = vi.fn();
    const action = applyConsentFailure(
      apiError(422, "REGISTRATION_CONSENT_REQUIRED"),
      resetAgreement,
      openConsentDialog,
    );
    expect(action).toBe("reaccept");
    expect(resetAgreement).toHaveBeenCalledTimes(1);
    expect(openConsentDialog).toHaveBeenCalledTimes(1);
  });

  it.each([
    new ApiError(422, "提交内容校验未通过，请检查后重试", { code: "VALIDATION_ERROR" }),
    new ApiError(422, "backend detail", null),
    new ApiError(503, "服务暂时不可用，请稍后重试", { code: "HTTP_503" }),
    new Error("unexpected"),
  ])("leaves unrelated failures to the normal error mapper (%s)", (error) => {
    const resetAgreement = vi.fn();
    const openConsentDialog = vi.fn();
    expect(consentFailureAction(error)).toBeNull();
    expect(consentFailureMessage(error)).toBeNull();
    expect(
      applyConsentFailure(error, resetAgreement, openConsentDialog),
    ).toBeNull();
    expect(resetAgreement).not.toHaveBeenCalled();
    expect(openConsentDialog).not.toHaveBeenCalled();
  });
});
