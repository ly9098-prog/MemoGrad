# GitHub Actions 发布单节点 K3s

`.github/workflows/deploy.yml` 的 Deploy 工作流提供按 release tag 手动发布镜像的入口，不再调用 Compose，不在生产主机构建，不公开 Kubernetes API，也不执行数据库 Schema 迁移。

## 首次配置

在 GitHub 仓库 Settings → Environments 创建 `production`，限制部署分支为 main；按运维安排设置所需审核人。工作流使用该 environment，代码没有额外强制审批步骤。

在 production 环境或仓库 Actions Secrets 中配置：

| Secret | 内容 |
| --- | --- |
| `DEPLOY_HOST` | 已核验的生产 DNS 名称或 IPv4 地址，SSH 使用 22 端口 |
| `DEPLOY_USER` | 固定为 `memograd-deploy`，SSH key 绑定强制命令 |
| `DEPLOY_KEY` | 专用无口令 SSH 私钥，禁止提交仓库 |
| `DEPLOY_KNOWN_HOSTS` | 从可信管理渠道取得并核对的服务器 OpenSSH known_hosts 记录，包含与 DEPLOY_HOST 匹配的主机标识 |

SSH 开启 StrictHostKeyChecking，使用可信渠道确认的 known_hosts 与专用私钥。以 root 所有、0755 权限安装 `deploy-ssh.sh`。部署用户的 authorized_keys 使用 `restrict,command="<deploy-root>/deploy/k3s/deploy-ssh.sh"`。sudoers 仅允许 `/usr/bin/python3 -I <deploy-root>/deploy/k3s/deploy_gateway.py *`。wrapper、gateway、release.py 及其父目录由 root 管理，部署用户无写权限。网关仅接受 `upload RUNID-ATTEMPT`、`start RUNID-ATTEMPT` 和 `status RUNID-ATTEMPT`，拒绝 shell、端口转发、源码和可执行文件上传。

在仓库 Actions Variables 配置两个前端构建 origin：

| Variable | 当前生产值 |
| --- | --- |
| `USER_WEB_BASE_URL` | `https://xzshub.top` |
| `ADMIN_WEB_BASE_URL` | `https://admin.xzshub.top` |

两个 origin 也可以在运行 Deploy 时同时填写，覆盖仓库变量。普通 Publish 仍允许不填；通过 Deploy 调用时必须提供两个合法 HTTPS origin，并与服务器当前 app-env 中的生产 origin 一致。GHCR 使用每次运行的 GITHUB_TOKEN，服务器不会收到 token、registry authfile 或 kubeconfig。

Environment、Secrets、Variables 应在首次发布前核实。安全加固后的工作流需要与服务器预装的网关一起更新。GitHub 完整构建与生产发布分别验收。

## 使用方法

1. 将经过审查的代码及工作流合并到 main，在 main 历史中的目标提交创建语义化版本 tag，例如 `v3.6.7`。
2. Actions → Deploy → Run workflow，选择 main、填写 tag，必要时填写两个构建 origin。
3. 流程预检配置，固定 tag 的完整 commit SHA，确认它属于 origin/main 历史；对该 SHA 复用 CI 的后端静态架构、就绪边界和云 OCR 画像回归套件。本次工作流版本的 K3s 工具另行运行测试及严格 Kubernetes schema 验证。
4. 复用 Publish Container Images，checkout 固定 SHA 构建两个 linux/amd64 镜像；tag 在测试后移动则拒绝继续。后端三个角色共用一个镜像，Web/Admin 共用另一个，origin 在构建时写入。
5. 收集构建实际 digest 并核对 revision。在 GitHub runner 用 skopeo 导出 OCI 包，保留 digest、镜像索引与附属证明，计算归档 SHA-256。
6. 严格验证 SSH 主机，经网关上传 request 和两个 OCI 包三个数据文件。网关限定文件名、类型、大小、磁盘余量及新建目录，收到完整包才允许启动发布。目录为 0700，文件为 0600，发布程序由服务器独立维护。
7. 独立 systemd oneshot 服务执行发布，Actions 最多轮询 35 分钟。只有服务成功退出，且匹配 release_id 的 result.json 为 succeeded，Actions 才成功。SSH 断线或 Actions 取消不直接杀死服务器发布进程。

`concurrency: production-k3s`、cancel-in-progress=false，服务器另有排他 flock。未取得锁的进程不能修改发布结果。排队仍遵循 GitHub concurrency 语义，不能把它当作不限长的部署队列。

## 服务器发布顺序

`release.py` 保留当前在线 Deployment 的配置、角色命令、资源和 PVC 绑定，仅替换应用及其数据检查 initContainer 的镜像。不更新 PostgreSQL/Redis Deployment、Secret 或持久化存储定义。

停机前完成包权限/摘要、磁盘余量、当前健康、CRI digest、源码 revision、前端 origin 和 server dry-run 核验。预检 Pod 使用独立 `schema-probe-env` Secret，其中只有 PostgreSQL 只读角色的连接串。它读取 alembic_version，要求等于镜像 migration heads，并只读挂载文件卷核对候选 UID/目录权限。Schema 变更仍使用单独维护的 `schema-migration-env` 与维护窗口。

暂停并记录备份与证书 timer，等待维护 service 的 ActiveState/Job（包括 activating 的 oneshot）结束。依次停止 Nginx、五个应用角色，并等旧 Pod 全退出；执行一次停写完整备份。成功才应用零副本的候选 Deployment，恢复应用，等待全部就绪后恢复入口。八个 Deployment 和 HTTPS 健康通过、原活跃 timer 已恢复，才更新 CURRENT_IMAGE_RELEASE 并报告成功。

单节点 Recreate 会有维护停机。传输和预检查在停机前完成，实际停机还取决于备份、退出和启动时长，不承诺零停机。

## 失败处理

| 阶段 | 行为 |
| --- | --- |
| 导包、校验、Schema、dry-run | 原业务继续运行，流程失败 |
| 旧应用已停、候选尚未启动 | 尝试恢复原 Deployment 镜像，使用当前 K3s 数据卷，应用就绪后恢复入口 |
| 候选可能已有写入 | 关闭入口，保留镜像、数据和 PENDING_RELEASE；不自动运行旧镜像或迁移前 Docker 卷 |
| timer 恢复失败 | 逐一尝试恢复其余 timer，报告失败并保留待处理标记 |
| runner 断线、取消或超时 | 服务器服务独立执行；先查结果，不能立即重跑或清除待处理标记 |

操作目录为 `<deploy-root>/deploy/k3s/.generated/actions-RUNID-ATTEMPT`，单元为 `memograd-release-RUNID-ATTEMPT.service`。公开 result.json 只含状态、阶段、release_id、是否开始候选写入和是否恢复原应用。私密 operations.log、probe 诊断、Deployment 清单留在服务器，不上传 artifact 或打印到 Actions。检查 PENDING_RELEASE 后应先确认镜像、入口、写入与 timer 状态，不能删除标记来绕过保护。

## 验证与限制

- 此流程只发布业务镜像。Schema、配置、K3s 升级和数据恢复需独立维护流程。
- 导包和备份占用磁盘，空间不足在停机前拒绝。镜像、操作包、历史 systemd 单元不在本轮自动删除，需按回退策略定期清理。
- CI 使用校验 SHA-256 的 actionlint 验证全部工作流，运行打包、受限 SSH 网关、systemd 状态、候选版本和故障恢复测试。CI、Deploy 和 Publish 的外部 Action 均固定到完整 Git commit SHA。
- 2026-12-28 已通过 GitHub Actions Deploy `52167904340` 完成首次远程完整构建、受限 SSH 上传和单节点 K3s 生产发布，目标为 tag `v5.6.0`、revision `9ffaa3a63`。发布 run 全阶段成功，生产 8 个 Deployment 就绪，公网健康与官网 3D 浏览器验收通过。

2026-12-27 本地验证：设置 K3S_SCHEMA_DIR 后，完整 K3s 工具测试 244 项、119 个 subtest 通过；Deploy、Publish、CI 三个工作流通过 actionlint v1.7.12；Ruff lint/format 与 diff 空白检查通过。2026-12-28 发布前修正 Deploy 门禁，目标 revision 现复用 CI 的后端静态架构、就绪边界与云 OCR 画像回归套件，K3s 工具继续独立验证；工作流测试 53 项、readiness 69 项与 cloud OCR 30 项本地通过，完整 Deploy run `52167904340` 全绿。

官方依据：[复用工作流](https://docs.github.com/en/actions/how-tos/reuse-automations/reuse-workflows)、[工作流语法与 concurrency](https://docs.github.com/en/actions/reference/workflows-and-actions/workflow-syntax)、[skopeo copy](https://github.com/containers/skopeo/blob/main/docs/skopeo-copy.1.md)、[systemd-run](https://www.freedesktop.org/software/systemd/man/latest/systemd-run.html)。本轮已联网核对这些接口，并只读核对生产 ctr import 参数及维护 service 状态。
