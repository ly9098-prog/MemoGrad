# OCR 修复案例语料索引（BUGS Cases 1–6）

> 2026-11-08 自 `docs/project/BUGS.md` 拆分；2026-12-12 拆为索引与单案例文件，完整原文仍保留在仓库内。

## 目的

保存 2026-06/07 OCR 修复轮次的历史语料：原题、图片核对后的期望解析、异常点/修复要求、OCR 原文、导入后审核态、中间修复结果和验收用例。索引只负责导航，不替代单案例原文。

## 状态

**`historical corpus / regression evidence`**（历史语料 / 回归证据）。六个案例当时均记录为“已修复”；当前实现是否仍符合预期，以代码和 `backend/tests/` 中的回归测试为准。

## 案例索引

| 案例 | 问题摘要 | 原行范围 | 文件 |
|---|---|---|---|
| 案例一 | 横排选项粘连/截断，`P_1…P_4` 下标丢失，客观题答案缺失。 | 11–190 | [case-01.md](ocr_fix_cases/case-01.md) |
| 案例二 | 题干与横排选项粘连，`P_3=3` 被误作 `P_i=3` 且设问丢失。 | 191–367 | [case-02.md](ocr_fix_cases/case-02.md) |
| 案例三 | OCR 破坏 `P_1/P_2/P_3` 下标，AI 修复缺少下标改写证据。 | 368–547 | [case-03.md](ocr_fix_cases/case-03.md) |
| 案例四 | 栈操作代码被拆断，参数 `a/b` 误作选项，D/C/B/A 倒序需按键恢复。 | 548–1250 | [case-04.md](ocr_fix_cases/case-04.md) |
| 案例五 | 与案例四同图的重复压测：代码拆断、选项倒序、代码污染选项。 | 1251–1953 | [case-05.md](ocr_fix_cases/case-05.md) |
| 案例六 | 结构体定义需整体保留，连续大写遍历序列不得拆字，答案区回填 `A`。 | 1954–2021 | [case-06.md](ocr_fix_cases/case-06.md) |

## 回归使用

1. 先读案例顶部的“修复”和“回归测试”，定位现有测试；再用“图片核对后的期望解析数据”作为断言基线。
2. 回归输入取“OCR 原文 / 导入原始信息”和“OCR / AI 原始数据”；“解析数据”若是修复前结果，只作缺陷证据，不能当期望输出。
3. 修改 `question_splitter.py`、`question_normalizer.py`、`ai_repair.py`、`answer_matcher.py` 或 `code_integrity.py` 后，至少复跑对应案例测试；新增行为应补独立回归用例。
4. 涉及代码块时，重点检查代码行未被拆成选项、下标未被无证据改写、连续字母序列未被拆字、图片答案已回填。

## 语料边界

案例中的 OCR/AI 原始 JSON、导入后审核态和中间修复结果都是**当时的历史证据**，不是当前实现事实或期望输出。不要直接把 raw payload 当 golden fixture；如需当前协议或行为，回到代码、运行时 OpenAPI 和现有测试核实。

原文件 2,030 行 = 头部 10 行 + 案例正文 2,011 行（原行 11–2,021）+ 尾部分隔与链接 9 行。拆分后六个案例文件共 2,035 行（原文 2,011 行 + 新增标题/回链 24 行），原文逐行保留。

## 相关链接

- [BUGS](../project/BUGS.md) — 案例状态汇总与回归测试索引
- [BUGS_HISTORY](../project/BUGS_HISTORY.md) — 结构化缺陷历史归档
- [OCR_FLOW](../architecture/OCR_FLOW.md) — OCR 导入架构流程
- [TROUBLESHOOTING](TROUBLESHOOTING.md) — OCR 故障排查手册
- [OPERATIONS](OPERATIONS.md) — OCR 运维手册
