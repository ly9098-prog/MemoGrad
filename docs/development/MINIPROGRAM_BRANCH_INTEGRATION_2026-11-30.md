# 小程序分支合入 main

日期：2026-11-30（Asia/Shanghai）。用户授权合并小程序改动到 main，并清理已吸收的分支／工作树。

## 集成范围与历史处理

- main 起点：`27ae1704`。
- 小程序主改动分支：`codex/miniprogram-package-quality`，集成端点 `93ab4299`。
- 盲测补充分支：`codex/miniprogram-blind-card`，端点 `1a73c10a`。
- 历史存在大量 patch 等价但 SHA 不同的提交。`94801ed0` 与 main 上 `a392c95f` 的小程序 patch-id 完全一致，作为功能共同基线；集成在 main 完整树上应用该基线至小程序分支端点的增量，保留 main 已有依赖、CI、错题导出、格式化和其他修复，再记录两条分支历史的合并关系。
- 盲测分支独有的四个 UI 提交与小程序分支对应提交逐项 patch-id 相同：`e79a3641/1ab5fc74`、`f6754f7e/f57bfb41`、`43dc85d6/0f594176`、`715312c9/135cfb0a`。额外 `1a73c10a` 的答案工具双副本和三处导出契约修复已应用并验证。
- 保留小程序完整题组导航所需后端接口／回归，以及分支内已提交的两端顺序推进题量修复；未回退 main 上错题导出或依赖升级。
- 唯一增量冲突为 wrong-book 架构门禁的 `due_only` 关键字转发断言，两边功能相同，保留 main 可复用实现并增加导航契约。

## 验证

- 小程序 493 项通过，覆盖 wrong-book、wrong-detail、mistake-workflow、盲测、包质量、主包大小、答案双副本／边界、刷题偏好与章节诊断。
- 后端 104 项通过，覆盖任务流 SQL／完整题组、服务契约、API 请求、请求边界、投影边界。
- Web 3 文件 31 项通过：practice setup、practice request、practice；typecheck 通过，lint 0 错误／77 条现有警告。
- 相关 Python Ruff、后端 compileall、暂存区 diff 检查通过。
- 测试日志位于本机 `/tmp/wrong-review/merge-{node,backend,typecheck,lint,web-test}.log`。

## 清理边界

仅删除 main 已可达的本地功能分支；工作树先由 Codex 归档保存可恢复快照。主工作树原有 `prompts/tasks/current_task.md`、`sync-to-windows.sh` 修改及未跟踪 `clean-wsl-memory.sh` 保留。备份分支 `backup/pre-dependabot-rewrite` 仍为历史整理前谱系，保留；不删除远端分支、不推送、不部署。
