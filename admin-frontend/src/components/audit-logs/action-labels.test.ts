import { describe, expect, it } from "vitest";
import {
  ACTION_LABELS,
  RESOURCE_TYPE_LABELS,
  actionLabel,
  operatorLabel,
} from "./action-labels";

describe("operatorLabel", () => {
  it("prefers the operator name over the numeric id", () => {
    expect(operatorLabel("admin", 1)).toBe("admin");
  });

  it("falls back to the id when the name is missing", () => {
    expect(operatorLabel(null, 7)).toBe("#7");
  });

  it("ignores a blank name and falls back to the id", () => {
    expect(operatorLabel("   ", 3)).toBe("#3");
  });

  it("uses system when neither name nor id exists", () => {
    expect(operatorLabel(null, null)).toBe("system");
  });
});

describe("audit labels for notification sends", () => {
  it("maps backend notification.send action and notification resource", () => {
    expect(ACTION_LABELS["notification.send"]).toBe("发送站内通知");
    expect(RESOURCE_TYPE_LABELS.notification).toBe("站内通知");
    expect(actionLabel("notification.send")).toBe("发送站内通知");
  });
});
