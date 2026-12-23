import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { runInNewContext } from "node:vm";
import { describe, expect, it } from "vitest";
import {
  exportLayoutForPreset,
  MISTAKES_EXPORT_DEFAULT_LAYOUT,
  MISTAKES_EXPORT_GROUP_OPTIONS,
  MISTAKES_EXPORT_LAYOUT_PRESETS,
  MISTAKES_EXPORT_POSITION_OPTIONS,
  MISTAKES_EXPORT_SORT_OPTIONS,
  MISTAKES_EXPORT_SPACE_OPTIONS,
} from "./mistakes-export-options";

function miniProgramOptions(): Record<string, unknown> {
  const captured: { data?: Record<string, unknown> } = {};
  const source = readFileSync(resolve(process.cwd(), "../miniprogram/subpackages/export/export-config/export-config.js"), "utf8");
  runInNewContext(source, {
    require: () => ({}),
    Page: (page: { data: Record<string, unknown> }) => { captured.data = page.data; },
  });
  return JSON.parse(JSON.stringify(captured.data));
}

describe("mini-program export configuration parity", () => {
  it("keeps every option and preset aligned with the mini-program configuration page", () => {
    const mini = miniProgramOptions();
    expect(MISTAKES_EXPORT_SORT_OPTIONS).toEqual(mini.SORT_OPTIONS);
    expect(MISTAKES_EXPORT_GROUP_OPTIONS).toEqual(mini.GROUP_OPTIONS);
    expect(MISTAKES_EXPORT_POSITION_OPTIONS).toEqual(mini.POSITION_OPTIONS);
    expect(MISTAKES_EXPORT_SPACE_OPTIONS).toEqual(mini.SPACE_OPTIONS);
    expect(MISTAKES_EXPORT_LAYOUT_PRESETS).toEqual(mini.LAYOUT_PRESETS);
    expect(MISTAKES_EXPORT_DEFAULT_LAYOUT).toEqual({
      sortBy: mini.sortBy,
      groupBy: mini.groupBy,
      answerPosition: mini.answerPosition,
      analysisPosition: mini.analysisPosition,
      spaceStyle: mini.spaceStyle,
    });
  });

  it.each(MISTAKES_EXPORT_LAYOUT_PRESETS)("builds the $label layout without UI metadata", (preset) => {
    expect(exportLayoutForPreset(preset)).toEqual({
      sortBy: preset.sortBy,
      groupBy: preset.groupBy,
      answerPosition: preset.answerPosition,
      analysisPosition: preset.analysisPosition,
      spaceStyle: preset.spaceStyle,
    });
  });
});
