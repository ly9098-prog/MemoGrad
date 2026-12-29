# 公式、函数图、知识图谱与导出

> 主题导航，更新于 2026-12-29。公式与导出是独立内容域，不要混入刷题/复习核心链路。

## 公式与知识图谱

| 主题 | 文档 |
|---|---|
| 数学公式图片架构（历史设计） | [MATH_IMAGE_ARCHITECTURE](../architecture/MATH_IMAGE_ARCHITECTURE.md)；当前 27 阶段管线见 [OCR_FLOW](../architecture/OCR_FLOW.md) |
| 公式库兼容 | [FORMULA_LIBRARY_COMPATIBILITY](../architecture/FORMULA_LIBRARY_COMPATIBILITY.md) |
| 公式导出兼容 | [FORMULA_EXPORT_COMPATIBILITY](../architecture/FORMULA_EXPORT_COMPATIBILITY.md) |
| 公式阅读器 UI | [FORMULA_READER_UI](../frontend/FORMULA_READER_UI.md) |
| 公式 408 内容审校 | [FORMULA_408_CONTENT_REVISION_2026-11-25](../project/FORMULA_408_CONTENT_REVISION_2026-11-25.md) |
| 公式图片导入/审查 | [FORMULA_GEOMETRY_IMPORT_2026-11-24](../backend/FORMULA_GEOMETRY_IMPORT_2026-11-24.md)、[FORMULA_GEOMETRY_REVIEW_2026-11-24](../backend/FORMULA_GEOMETRY_REVIEW_2026-11-24.md) |
| 知识图谱交互/布局 | [KNOWLEDGE_GRAPH_COMPATIBILITY](../architecture/KNOWLEDGE_GRAPH_COMPATIBILITY.md)、[KNOWLEDGE_GRAPH_SMOOTH_DRAG_2026-11-19](../frontend/KNOWLEDGE_GRAPH_SMOOTH_DRAG_2026-11-19.md) |
| 知识图谱章节导出 | [KNOWLEDGE_GRAPH_CHAPTER_EXPORT_2026-11-19](../frontend/KNOWLEDGE_GRAPH_CHAPTER_EXPORT_2026-11-19.md) |
| Admin 图谱页面 | [ADMIN_KNOWLEDGE_GOVERNANCE_COMPATIBILITY](../architecture/ADMIN_KNOWLEDGE_GOVERNANCE_COMPATIBILITY.md) |

## 导出

| 主题 | 文档 |
|---|---|
| 错题 PDF | [EXPORT_PDF](../EXPORT_PDF.md) |
| 导出发布边界 | [backend/EXPORT_RELEASE](../backend/EXPORT_RELEASE.md) |
| 性能基线 | [export-performance-baseline](../export-performance-baseline.md) |
| 导出请求兼容 | [EXPORT_REQUEST_COMPATIBILITY](../architecture/EXPORT_REQUEST_COMPATIBILITY.md) |
| 导出 API | [04 API 分册](../backend/api/04-behavior-ai-stats.md) / [06 API 分册](../backend/api/06-pomodoro-exam-formula-guest.md) |

## 当前边界

- PDF 始终可用；DOCX 和 WebSocket 状态由后端能力/开关决定，前端不能假设开启。
- 导出任务异步执行，有快照、重试/重新导出、下载/流式状态。
- 公式卡 ID 在 `admin_ai_model_configs` 等软删除模型中必须稳定；删除用软删除，不重建换 ID。
- 知识图谱/推荐必须复用现有模型和权限边界，不扩张为独立推荐系统或社区。
