"use client";

import { CustomSelect } from "@/components/ui/custom-select";
import styles from "./mistakes-export.module.css";
import {
  exportLayoutForPreset,
  MISTAKES_EXPORT_GROUP_OPTIONS,
  MISTAKES_EXPORT_LAYOUT_PRESETS,
  MISTAKES_EXPORT_POSITION_OPTIONS,
  MISTAKES_EXPORT_SORT_OPTIONS,
  MISTAKES_EXPORT_SPACE_OPTIONS,
  type MistakesExportLayout,
} from "@/lib/learner/mistakes-export-options";

const LAYOUT_FIELDS = [
  { field: "sortBy", label: "排序方式", options: MISTAKES_EXPORT_SORT_OPTIONS },
  { field: "groupBy", label: "分组方式", options: MISTAKES_EXPORT_GROUP_OPTIONS },
  { field: "answerPosition", label: "答案", options: MISTAKES_EXPORT_POSITION_OPTIONS },
  { field: "analysisPosition", label: "解析", options: MISTAKES_EXPORT_POSITION_OPTIONS },
  { field: "spaceStyle", label: "答题空间", options: MISTAKES_EXPORT_SPACE_OPTIONS },
] as const;

export function MistakesExportSettings({
  layout,
  onChange,
  disabled,
}: {
  layout: MistakesExportLayout;
  onChange: (layout: MistakesExportLayout) => void;
  disabled: boolean;
}) {
  const currentPreset = MISTAKES_EXPORT_LAYOUT_PRESETS.find((preset) =>
    LAYOUT_FIELDS.every(({ field }) => preset[field] === layout[field]),
  );

  return (
    <section className={styles.settings} aria-label="导出版式设置">
      <fieldset className={styles.fieldset}>
        <legend className={styles.sectionTitle}>版式模板</legend>
        <div className={styles.presets}>
          {MISTAKES_EXPORT_LAYOUT_PRESETS.map((preset) => (
            <button
              key={preset.value}
              type="button"
              aria-pressed={currentPreset?.value === preset.value}
              disabled={disabled}
              onClick={() => onChange(exportLayoutForPreset(preset))}
              className={styles.preset}
            >
              <span className={styles.presetTop}>
                <span className={styles.presetName}>{preset.label}</span>
                <span className={styles.choiceIndicator} aria-hidden="true" />
              </span>
              <span className={styles.presetCaption}>{preset.caption}</span>
            </button>
          ))}
        </div>
      </fieldset>

      <div>
        <div className={styles.settingsHeading}>
          <h3 className={styles.sectionTitle}>内容与排版</h3>
          {!currentPreset && <span className={styles.customLabel}>已自定义</span>}
        </div>
        <div>
          {LAYOUT_FIELDS.map(({ field, label, options }) => (
            <div key={field} className={styles.settingRow}>
              <label htmlFor={"mistakes-export-" + field} className={styles.settingLabel}>
                {label}
              </label>
              <CustomSelect
                id={"mistakes-export-" + field}
                aria-label={label}
                value={layout[field]}
                options={[...options]}
                onChange={(value) => onChange({ ...layout, [field]: value })}
                disabled={disabled}
                clearable={false}
                className={styles.select}
              />
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}
