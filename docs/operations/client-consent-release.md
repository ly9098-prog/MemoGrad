---
title: 客户端协议版本与登录发布检查
type: how-to
status: active
owner: deploy
updated: 2026-12-29
tags: [auth, deploy, miniprogram, admin]
canonical: true
---

# 客户端协议版本与登录发布检查

适用于小程序、用户 Web、Admin 共用前端工程和后端的发布、回退与登录排障。每次发布都核对协议兼容性；只有协议内容或明确的同意要求发生变化时才评审升级协议版本，不随应用 tag、发布日期或普通 UI 修改自动更新。

## 版本含义与身份边界

| 项目 | 含义与核对位置 | 发布要求 |
| --- | --- | --- |
| 应用版本 | release tag、完整 Git SHA、前后端镜像 digest | 证明实际发布了哪些代码；main 最新提交不等于 tag 内容或生产版本 |
| 用户协议版本 | 请求 `agreement_version`；后端 `USER_AGREEMENT_VERSION` | 客户端展示、用户同意记录、请求值与后端有效值一致 |
| 隐私政策版本 | 请求 `privacy_version`；后端 `PRIVACY_POLICY_VERSION` | 与用户协议分别核对，两份文档不必总是同一天修订 |
| 角色健康协议 | `ROLE_HEALTH_PROTOCOL` | 独立的 worker/scheduler 健康与发布兼容约束，不能当作用户协议版本 |

`admin-frontend/` 同时构建用户 Web 和 Admin。普通用户 `/account/login` 与小程序走 `/api/v1` 的协议校验；管理员 `/login` 使用独立的 `/api/admin/v1` 登录契约，不能将所有 Admin 登录失败归因于普通用户协议，也不能为解决该故障混用身份、Cookie 或 Token。两类入口分别验收。

## 版本来源与当前保护边界

以下按 2026-12-29 工作区源码核对。两份协议的仓库默认值均为 `2026-12-26`；这不是生产配置证明，发布时重新读取目标 SHA 与运行实例。

| 环节 | 权威来源与现有实现 | 必须补充的核对 |
| --- | --- | --- |
| 发布取值 | `deploy/k3s/consent_versions.py --revision <完整SHA>` 读取该 SHA 的 `miniprogram/config.js`，校验唯一 ISO 日期 | 不读取另一个工作树、最新 main 或本机 `.env` 来代替目标 tag |
| 小程序 | `config.js` 的 `AGREEMENT_VERSION`、`PRIVACY_POLICY_VERSION`；协议页、登录请求、`utils/privacy.js` 的同意记录共用 | 核对实际上传/预览包和 API 环境；旧包不会因后端部署自动更新 |
| 用户 Web / Admin 镜像 | `src/lib/auth/consent-versions.ts`；Dockerfile 接收 `NEXT_PUBLIC_USER_AGREEMENT_VERSION`、`NEXT_PUBLIC_PRIVACY_POLICY_VERSION` 构建参数 | `NEXT_PUBLIC_*` 在 `next build` 时内联；只改运行时环境或重启旧镜像不能修改浏览器产物 |
| Publish / Deploy | 从完整发布 SHA 解析两个版本，传入前端构建并写入镜像标签，候选复用和提升也比较标签 | 旧 tag 仍是旧源码；新工具不会让旧 tag 自动包含登录修复 |
| 后端 | `backend/app/core/config.py` 默认值与运行时配置；`validate_registration_consent` 严格比较两个版本 | 检查 `app-env` 对应字段以及运行中 API 的有效配置；不能只看示例、协议页面或 Secret 对象 |
| 服务器发布预检 | 仓库 `deploy/k3s/release.py` 检查前端协议标签；`app-env` 中存在对应字段时比较其值，不一致或缺标签拒绝 | 字段未显式设置时仍需核对后端镜像默认值；服务器工具必须独立安装并验证，网关升级不证明 `release.py` 已更新 |

前端镜像标签为 `io.memograd.user-agreement-version`、`io.memograd.privacy-policy-version`。构建标签与契约测试帮助检查产物，不替代真实请求验收。普通 Deploy 只更新镜像，保留在线配置，不自动修改 Secret、协议版本或服务器发布工具。

## 每次发布前的必填检查

1. 固定发布 tag 的完整 SHA，确认所需登录修复位于该提交中；前后端镜像绑定同一目标源码，记录各自 digest。修复晚于旧 tag 时创建新 tag，不移动旧 tag，也不靠重跑旧 tag 声称修复已上线。
2. 分别记录目标源码的小程序版本、Web 两个构建参数及镜像标签、后端默认值、生产配置和运行实例有效值。当前机制下，对应协议的值必须一致；任何一项未知或不一致，先解决后再发布。
3. 核对用户 Web/Admin 构建 origin、小程序目标 API、体验版/正式版/本地预览包来源。先确认请求实际到达预期环境，再比较版本。
4. 核对服务器 `release.py` 的已安装版本或校验和与协议预检能力。无法证明已安装时按“未启用自动保护”处理，不能将仓库测试通过写成生产已有拦截。更新工具、配置或重启继续单独获得生产授权。
5. 执行下方相关回归，并为用户 Web、小程序和 Admin 各安排登录验收；记录上一版客户端和镜像在目标后端下的兼容或明确阻断结果。协议值发生变化时，先完成下一节的切换评审。

## 协议升级与回退

当前 `validate_registration_consent` 严格相等比较，不能假设存在接受多个协议版本的滚动兼容窗口，或依赖尚未经验证的动态下发与重新同意流程。小程序已有安装包、体验版和浏览器旧页面可能长期携带旧值，不能假设更换镜像会同步更新所有客户端。

1. 明确变更的协议、正文、版本与需要重新同意的范围；同步小程序配置和正文、Web 共享版本模块和正文、后端默认值及部署示例。已有同意记录必须按实际版本失效，由用户重新阅读并主动确认。
2. 在隔离环境验证“现用客户端 × 候选后端”“候选客户端 × 现用后端”“候选客户端 × 候选后端”和回退组合。前两组失败时，如实记录旧包受阻；不能只验证新新组合后就发布。
3. 发布前明确选择：实现并验证经评审的兼容机制，或在获授权维护窗口协调后端配置、镜像与客户端切换，并接受、说明旧客户端登录受阻及升级恢复路径。小程序需预先安排提审、体验版、正式版和旧包处理；“先改后端配置、再等前端发布”不能作为默认顺序。
4. 维护方案写明停写/备份、配置生效方式、切换与回退顺序。Secret 作为环境变量注入时，修改对象不会改变已运行容器，需按获授权方案使对应实例重新创建并验证有效值；禁止单改配置制造新旧实例差异。
5. 回退前核对旧镜像和旧客户端要求的版本及正文，并按数据安全与同意语义决定是否可回退。只回退镜像而保留不兼容配置会再次阻断登录；不得为了让旧包通过而任意降低版本或放宽服务端校验。无法安全回退时构建兼容修复的新版本。

## 发布后验收与故障处理

发布后先确认匹配 release_id 的成功结果、在线镜像 digest、配置有效值和请求目标环境，再逐项验收：

- 用户 Web：新页面能展示目标协议版本，未同意时不能继续；手动同意后走实际启用的登录方式并进入受保护页面。旧页面遇到过期错误应提示刷新并清除同意状态，重新加载后需用户确认。
- 小程序：分别检查待发布包和仍在使用的旧包；记录设备、微信版本、包版本、API 环境和结果。重新编译/升级后使用新 `wx.login` code 完成真实身份交换，进入受保护页面并验证会话。保留学习数据，不以清空全部本地数据代替修复。
- Admin：使用独立管理账号完成实际启用的登录方式、会话恢复和受保护页面访问，单独记录结果。
- 未同意、用户协议过期和隐私政策过期分别被拒绝；不得自动勾选、伪造同意记录，或捕获过期错误后直接替换版本重试。

`/health/live`、`/api/v1/health`、`/welcome` 和 `/login` 返回 200 只能作为可达性证据。占位微信 code 从 422 变为 401，只能证明通过协议校验，不能证明真实登录或会话验收完成；mock、本地回归和生产验收分别记录。

排障按以下证据分类；请求日志只保留 request_id、路径、HTTP 状态、稳定错误码、两个公开版本值与产物版本，禁止记录微信 code、OAuth state、验证码、密码、Cookie 或 Token。

| 现象 | 下一步 |
| --- | --- |
| `REGISTRATION_CONSENT_REQUIRED` | 确认真实用户完成同意，核对请求字段；不能由客户端自动补同意 |
| `REGISTRATION_CONSENT_OUTDATED` | 对照实际包/页面值、镜像构建值、后端实例有效值；刷新/升级后仍失败需修正发布组合 |
| 旧版本仅返回通用 `HTTP_422` | 结合脱敏请求和服务端日志定位，不能仅凭状态码断定协议故障 |
| `VALIDATION_ERROR` | 检查请求结构、字段类型、Content-Type 和字段限制 |
| 401、403、503 或 Admin 登录失败 | 按对应身份域、来源校验、凭据或依赖错误排查，不套用普通用户协议结论 |
| 发布预检报协议标签/配置不匹配 | 保留失败现场和待处理标记，按发布手册处理；修正配置/产物/工具组合后重试，不跳过预检 |

## 本地验证入口

在已按模块 README 安装依赖的隔离环境执行。以下针对协议契约，不替代各模块原有 CI 门禁和真实设备/生产验收。

```bash
# 仓库根：发布版本解析、工作流契约、镜像标签与配置拒绝
python3 -m pytest deploy/k3s/tests/test_consent_versions.py deploy/k3s/tests/test_release.py -q

# backend/：跨端默认值、实际 Publish 传参、微信会话与 Web 启动错误契约
APP_ENV=test python -m pytest tests/test_auth_consent_build_contract.py tests/test_api/test_auth_session.py tests/test_api/test_auth_start_error_contract.py -q

# miniprogram/：请求协议、旧同意记录、登录与跳转
node --test tests/test-api-client-contract.js tests/test-guest-experience.js tests/test-login-launch-resume.js

# admin-frontend/：缺同意、过期与刷新交互的错误处理契约
npm run test -- src/lib/auth/consent-errors.test.ts
```

发布记录至少填写：tag/完整 SHA、前后端 digest、两个镜像协议标签、小程序包版本/来源/API 环境、后端配置与实例有效值、服务器预检工具版本、旧客户端兼容结论、三端登录结果、回退组合以及未验证项。未知项写“未验证”，不能以健康检查替代。

将以下模板填入当次发布记录；每个“协议版本”字段分别写用户协议和隐私政策值。发布前的未知项阻止开始发布，发布后的登录验收未完成则保持“待验收”。

```text
目标 tag / 完整 SHA：
后端 digest / 前端 digest：
协议版本：小程序包值 / Web 构建参数 / 镜像标签 / 后端默认值：
协议版本：生产配置 / 运行中 API 有效值（核验时间与方式）：
小程序包版本 / 来源 SHA / 体验或正式渠道 / API 环境：
服务器 release.py 版本或校验和 / 协议预检能力核验：
旧客户端 × 候选后端 / 候选客户端 × 现用后端 / 候选组合：
升级切换方案与旧包受阻处理（版本不变时注明）：
回退镜像 / 配置 / 客户端组合及验证：
Deploy run / release_id / 匹配的最终结果：
小程序真机 / 用户 Web / Admin 实际登录与受保护页面结果：
未验证项 / 验收结论：
```

## 复发依据与维护

- [2026-12-26 邮箱登录与 2026-12-29 微信/GitHub 登录记录](../project/BUGS_HISTORY.md)：前端旧值 `2026-11-20` 与运行配置 `2026-12-26` 分离；个别 GitHub 请求缺少原始日志，协议不一致仅为强候选，不能补写为已证实根因。
- [真机登录 422 对照证据](miniapp-device-regressions_2026-12-29.md)：同一占位 code 仅改协议值的差异与真实登录未验证边界。
- [GitHub Actions 发布手册](k3s-github-actions.md)、[多身份认证](../auth/multi-identity-auth.md)：生产操作与身份契约仍遵循各自正文。

修改协议、登录请求、构建参数、镜像标签、Secret 生效方式或发布预检时，同步本页、相关模块说明和故障/发布记录。本文规定检查流程；本次仅更新文档与规范，未新增自动门禁、安装服务器工具或执行生产登录。

外部复核（2026-12-29）：[Next.js 官方环境变量文档源码](https://github.com/vercel/next.js/blob/canary/docs/01-app/02-guides/environment-variables.mdx)确认 `NEXT_PUBLIC_*` 在构建时固定；[Next.js 项目同类讨论](https://github.com/vercel/next.js/discussions/17641)记录 Docker 运行时传参的问题；[Kubernetes Secret 环境变量说明](https://kubernetes.io/docs/tasks/inject-data-application/distribute-credentials-secure/)确认已运行容器需重启才能读取更新值。项目行为以目标版本源码及运行证据为准。
