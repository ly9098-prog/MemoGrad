# API 规范 · 通用约定

[← 返回 API 规范索引](../API_SPEC.md)

> 2240AI 全量 API 接口规范。Base URL: `/api/v1`
>
> 2026-08-10 更新原因：题目/科目关系已从 `subject`（string code，如 "math2"）迁移为 `subject_id`（int，FK `subjects.id`），响应中展开 `subject_code` / `subject_name`；本规范相关参数表与 JSON 示例已同步更新。
>
> 2026-10-23 更新原因：复习与错题本接口按当前路由修正——`/review/schedule-submit`、`/review/batch-submit`、`/review/grade-submit`、`PUT /wrong-questions/{id}/quality` 均不存在（已移除），评分提交统一为 `POST /review/grade-batch`；补登记 `/review/today/next-batch`、`/review/{schedule_id}/master|unmaster`、`/review/history` 与错题诊断（`/wrong-questions/diagnosis/*`）端点。
>
> 2026-11-04 更新原因：通用响应与错误码章节按当前 `PaginatedResponse`、`http_error_contract.py` 与无 success 外壳的实际实现修订。
>
> 2026-11-05 更新原因：按微信审核整改开放公式公共读取与游客试做，补充匿名/可选身份边界和游客接口。
>
> 2026-11-18 更新原因：补登记既有 PDF 手动恢复入口；修复新旧任务 fence 的原子交接与入队失败补偿，接口请求／响应和创建者权限不变。该段是当时本地实现状态，后续发布以 [DEPLOY_CHANGELOG](../../project/DEPLOY_CHANGELOG.md) 为准。
>
> 2026-11-19 本地安全修复：收紧题目审批/版本与进行中考试答案边界、App 写权限、AI 额度及反馈/预热输入；`/ai/error-analysis/prewarm` 接受 1–50 个正整数 ID 并按 ID 去重，反馈 detail 最大 2000 字符、每用户每分钟 20 次。完整实现与未验证边界见 [现有安全问题修复记录](../../security/MINIPROGRAM_SECURITY_FIXES_2026-11-19.md)；“未部署”仅为记录时状态，后续发布见 [DEPLOY_CHANGELOG](../../project/DEPLOY_CHANGELOG.md)。
>
> 2026-11-20 多身份认证：普通用户支持邮箱 OTP、GitHub 和小程序微信并显式绑定；`users.id` 保持学习数据所有者，`user_auth_identities` 为登录身份权威。完整契约见 [多身份认证与四域入口](../../auth/multi-identity-auth.md)。该批已随 2026-11-20 四域认证与 `v24_multi_identity_auth` 发布上线。
>
> 2026-11-21 普通用户只读浏览：不新增只读业务 API 或独立只读 JWT/Cookie；普通用户继续使用用户 token 与 `/auth/web/refresh`，由 Admin 读取依赖对题库/图谱开放明确的方法/路径白名单并返回安全投影。完整边界见 [普通用户只读浏览：历史独立只读方案](../../auth/ADMIN_READONLY_2026-11-21.md)。该方案已随 2026-11-21 统一 Web 与四域入口发布上线。
>
> 2026-11-22 普通用户分类：`/api/admin/v1/app-users` 管理全部普通用户，按身份集合返回 `user_type`、`registration_source`、`last_active_client`、`last_active_at` 与脱敏身份摘要；邮箱 OTP/身份邮箱验证仅接受 `client=web`，小程序只保留微信一键登录。
>
> 同批查询准入：公式列表/收藏列表的 q 最大 200 字符；公式列表/收藏/随机接口的 tags 最大 1024 字符、20 项；题目/公式随机接口的 exclude_ids 最大 4096 字符、200 项；练习 knowledge_point 最大 2048 字符、20 项。CSV 超限返回 422，在资源 SQL 前拒绝。错题任务流保留完整统计，但各组仅加载有限预览。

---

## 认证方式

默认所有接口需要 Header：

```
Authorization: Bearer <jwt_token>
```

以下三类为明确例外，不得据此放宽其他接口：

| 类型 | 接口 | 规则 |
| --- | --- | --- |
| 匿名 | `GET /formulas/{id}`、`GET /formulas/tags`、`/guest/practice/*` | 不读取身份，只返回公共内容 |
| 可选身份 | `GET /formulas/catalog`、`GET /formulas`、`GET /formulas/random/next`、`GET /practice/subjects` | 无 Header 按匿名返回；携带 Header 时完整校验，无效凭据返回 401，不降级为匿名 |
| 登录入口 | `/auth/login`、`/auth/email/*`、`/auth/github/*`、`/auth/refresh`、`/auth/web/refresh` | 使用微信 code、OTP challenge、OAuth 或 refresh token，不使用用户 access JWT |

收藏列表、收藏增删、个人学习数据和正式练习提交继续要求有效用户身份。匿名请求带 `favorite_only=true` 时返回空列表，不能读取他人收藏。

---

## 通用响应格式

2026-11-04 修订：App API 成功响应不再描述为 `{code, message, data}` 外壳。路由返回的资源对象或列表就是响应正文；分页直接使用 `PaginatedResponse` 形态：

```json
{
  "items": [],
  "total": 100,
  "page": 1,
  "page_size": 20,
  "total_pages": 5
}
```

`total=0` 时 `total_pages=0`；其他情况下 `total_pages` 至少为 1。各端点可能按既有契约使用其他列表形态或额外字段，新增端点必须核对所属模块而不是假设全局别名。

---

## 错误码

错误响应使用统一 `error` 对象，不使用数字成功码。客户端必须容忍未显式登记的 `HTTP_<status>` 兜底码，不能假设错误码枚举封闭：

```json
{
  "error": {
    "code": "HTTP_404",
    "message": "请求的资源不存在",
    "retryable": false,
    "request_id": "req_example",
    "trace_id": "trace_example"
  }
}
```

- `error.code` 为大写下划线机器码；`detail` 未提供可公开的稳定业务码时回退为 `HTTP_<status>`。
- `error.retryable` 由后端按错误类型或 429/502/503/504 判定；`request_id` 与 `trace_id` 在上下文可用时返回。
- 健康端点有专用轻量结构，不应按本错误对象解析；业务端点契约仍以对应章节为准。

2026-11-19 本地修复：未处理异常的脱敏 500 响应同样应用 CORS 与安全响应头。
允许来源可读取 `X-Request-ID`、`X-Trace-ID`，它们与错误正文中的规范化编号一致；
拒绝来源不会获得 `Access-Control-Allow-Origin`。生产模式继续设置 HSTS，认证路径
继续设置 `Cache-Control: no-store` 与 `Pragma: no-cache`。CORS 预检也有安全头和
关联编号，但由外层 CORS 提前返回，不再产生原 access start/finish 日志。
该段保留 2026-11-19 的记录时状态；后续发布批次与生产基线见 [DEPLOY_CHANGELOG](../../project/DEPLOY_CHANGELOG.md)。

---
