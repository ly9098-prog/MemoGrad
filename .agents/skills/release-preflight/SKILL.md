---
name: release-preflight
description: 在 MemoGrad 发布前评估候选 tag、单节点 K3s 镜像与 Schema 兼容性、用户协议与隐私版本、三端登录及回退条件，或复核发布验收证据时使用。按只读预检范围输出结论和阻塞项。
---

# MemoGrad 发布预检

先读[运维入口](../../../docs/operations/README.md)、[GitHub Actions 发布手册](../../../docs/operations/k3s-github-actions.md)和[客户端协议与登录发布检查](../../../docs/operations/client-consent-release.md)。预检使用现有制品、运行记录和允许的只读查询。创建或移动标签、发布 Release、触发工作流、小程序上传、生产变更及恢复各按明确授权执行。

## 固定候选版本

1. 确认目标语义化版本 tag、远端对应提交和最新 `origin/main`。用 `git rev-parse --verify 'refs/tags/<版本>^{commit}'` 解出完整提交 SHA，区分附注标签对象与提交。用 `git merge-base --is-ancestor <完整SHA> origin/main` 核对可达性，并确认要求的修复已包含在候选提交中。远端或本地引用过期时标明证据缺口。
2. 对齐同一提交的 CI、适用的可靠性门禁、测试分组与实际运行结果。核对前后端镜像 revision、digest、Web/Admin 构建 origin、目标环境和本次使用的发布工具版本。记录仍未生成的制品，在相应阶段补验。
3. 对比候选镜像的 Alembic heads 与目标库当前版本，核对服务器预检、角色健康协议、维护停机、可用备份与回退条件。普通 Deploy 只替换镜像。Schema、清单、配置或服务器工具有差异时，列出独立维护需求和先后顺序。

## 逐项核对用户协议和隐私政策

从仓库根读取候选提交的两项版本。本地 Linux 将脚本要求的 `GITHUB_OUTPUT` 指向标准输出，先将示例中的占位符替换为已核实的 40 位提交 SHA。

```bash
GITHUB_OUTPUT=/dev/stdout python3 deploy/k3s/consent_versions.py --revision '<完整SHA>'
```

分别记录每条链路的两个值、证据来源和核验时间。仅提取公开版本字段，避免输出完整配置或凭据。

| 环节 | 核对内容 |
|---|---|
| 微信小程序 | 候选源码 `miniprogram/config.js`、实际预览或上传包、包来源、API 环境、展示正文和请求版本。分别记录旧包和候选包。 |
| Web 构建 | `NEXT_PUBLIC_USER_AGREEMENT_VERSION` 与 `NEXT_PUBLIC_PRIVACY_POLICY_VERSION` 构建值、镜像协议标签和实际网页展示。已构建的浏览器代码需要通过新构建更新。 |
| 后端 | 候选镜像默认值、目标配置和运行实例有效值。用户协议对应 `agreement_version`，隐私政策对应 `privacy_version`，两份协议独立核对。 |
| 服务器 | 已安装 `release.py` 的版本或校验和、协议预检能力与结果。核对线上工具和仓库工具是否一致。 |

按协议规范的“本地验证入口”执行对应回归。协议升级时验证现用客户端与候选后端、候选客户端与现用后端、候选组合和回退组合，记录旧包受阻处理、维护窗口、切换顺序和用户重新同意流程。任何必需版本未知或错配，列为发布阻塞。

## 给出结论

- **发布前**　列出目标 tag、完整 SHA、核对项、证据、结论和缺失项。按“通过 / 阻塞 / 未验证”记录，缺少必需证据时明确暂缓及补验方法。保留 `deploy/k3s/.generated/ACTIVE` 保护。
- **已有发布记录**　用 Deploy run、`release_id` 和对应最终结果核对实际阶段。失败时检查 `PENDING_RELEASE` 与恢复状态，依据手册判定后续动作。
- **登录验收**　按协议规范的记录模板，分别核对小程序真机、用户 Web 的 `/account/login`、Admin 的 `/login` 实际登录、会话和受保护页面。普通用户还要覆盖未同意和两类协议过期。Admin 使用独立认证契约。健康检查、制品验证、三端登录各自记录结论，缺项保持“待验收”。
