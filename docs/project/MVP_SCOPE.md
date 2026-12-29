# MVP 范围

> 原最小可行产品清单。2026-09-23 改掉「导入管线开发中 / OCR 仅代码就绪」的过时状态。
> 现行产品范围见 `docs/project/ROADMAP.md`，不要把本文件当成还在做的阶段计划。
> **历史边界（2026-12-29）：** 本页保留早期 MVP 范围与当时判断，不是当前实现、导入格式或部署说明。当前生产运行于单节点 K3s，旧 Compose 仅作回退资料；当前导入入口、扫描 PDF 部署画像和能力边界见 [CURRENT_STATE](CURRENT_STATE.md)、[OCR_FLOW](../architecture/OCR_FLOW.md) 与 [ROADMAP](ROADMAP.md)。

---

## 核心功能（2026-09 历史清单）

- 微信登录 + 自动注册
- 题库管理（CRUD + 分页）
- 随机刷题 + 自动判分
- 错题本（自动收录 + 状态管理）
- AI 错题分析（模型由 Admin 配置；失败走降级缓存。错因分析以服务端核对过的作答事实为准）
- SM-2 间隔重复复习
- 题库导入（Excel/PDF/Word）
- 学习统计看板
- Docker Compose 部署

## 原「增强功能」（2026-09 历史清单）

这三项都不再是「开发中」：

- AI 辅助导题：已实现。入库仍必须经过 `question_imports` 和人工确认。
- OCR 扫描版 PDF：导入管线已实现。全量 E2E 准确率验收未在本文件确认。
- 导入管线：文本标准化、切分、答案匹配和审核发布已经接在现行导入流程上，不再单独立项。

408 考试、知识地图、公式卡、番茄钟、导出见路线图，不属于这份 MVP 清单。

## 非 MVP

- 社区 / 论坛
- 多人协作
- 实时功能
- 拍照搜题

---

## 相关链接

- [[docs/project/PROJECT_RULES.md|PROJECT_RULES]] — 长期项目规则
- [[docs/project/ROADMAP.md|ROADMAP]] — 现行范围
- [[docs/project/CHANGELOG.md|CHANGELOG]] — 项目变更记录
- [[docs/project/DEPLOY_PLAN.md|DEPLOY_PLAN]] — 部署与运维
- [[docs/project/DEPLOY_CHANGELOG.md|DEPLOY_CHANGELOG]] — 生产发布与部署变更记录
- [[docs/project/DEPLOY_BUGS_HISTORY.md|DEPLOY_BUGS_HISTORY]] — 部署问题与修复记录
- [[docs/project/BUGS_HISTORY.md|BUGS_HISTORY]] — 缺陷历史归档
