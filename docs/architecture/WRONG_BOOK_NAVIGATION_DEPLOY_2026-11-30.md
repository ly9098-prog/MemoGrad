# 错题完整题组导航：审查与后端生产发布

日期：2026-11-30（Asia/Shanghai）。用户明确要求代码审查、修复清理与更新后端部署。

## 审查和修复

范围为 `33e40bae` 引入的错题导航接口、小程序交接、任务流分组及关联回归；不代表全仓库审计。

- 修复等待完整队列期间切换阅读／盲测模式仍使用旧模式的问题。在实际跳转时读取模式，新增双向切换回归。
- 删除 `_task_flow_bucket`：全后端引用核查确认只有旧测试调用，业务已采用 `_task_flow_group_condition` SQL 条件；移除重复 Python 优先级规则和仅测试该死代码的用例。SQL 分类集成回归继续覆盖实际任务流与导航队列。
- 更新过时架构契约，使其覆盖既有 `due_only` 参数和新增导航范围；保留 SQL 条件冻结、阈值变异检测、列表排序和委派顺序检查。列表预算仅针对已上线的到期筛选／排序扩展从 50 调整至实际 58 行，其余函数仍限 50 行。
- 继续复用服务端用户／产品科目／科目／知识点／日期过滤和任务流 SQL 条件，详情页沿用按需加载；批量选择仍限制在可见范围。

代码提交：`177f9159`（包含前置导航实现 `33e40bae`）。未推送远端。

## 本地验证

- 后端 152 项：完整队列与 600 条数据、任务流服务契约、API 请求契约、请求与投影架构门禁、错题批处理、日期过滤。
- 小程序 418 项：wrong-book、mistake-workflow、wrong-detail、盲测、主包大小及包质量；全部通过。
- Wrong-book 架构门禁通过：页面 478 行、16 模块、113 委派。
- 相关 Python 文件 Ruff、`git diff --check` 通过。
- 一条既有 Starlette/httpx 弃用警告，不影响结果；未增加依赖。
- Windows 仅同步本次更改的导航运行模块，先校验与旧提交一致再备份，复制后核验 SHA256。
- 未做微信真机验收或小程序平台发布。

## 生产发布

目标 `/opt/22408-ai`。先逐文件比对生产源码，确认线上已有修复均保留；仅上传四个后端运行文件：路由、schema、reading 服务、wrong-question 服务。未使用整个工作树覆盖服务器。

备份／证据：`/data/backups/wrong-navigation-20261130/`。

包含旧源码归档、三角色旧镜像 ID 和容器 ID、受保护配置 SHA256、23MB PostgreSQL custom dump（`pg_restore --list` 可读）、Redis RDB 备份记录、发布包、构建日志、只读 SQL 探针及最终验证 JSON。备份未做完整恢复演练。

执行标准 `HEALTH_HOST=xzshub.top bash deploy/scripts/deploy.sh update`，保留 layer cache，替换 app／scheduler／worker；该脚本也 force-recreate 并 reload Nginx。admin／web／postgres／redis 容器 ID 保持不变。未修改受保护配置，未执行迁移、停库、清理镜像缓存或删除业务卷。

运行镜像：

| 角色 | SHA256 |
| --- | --- |
| app | `5e38a9812ef8224bd14b8c7e6f81afa84d4fd20d4ef7f2aa2eb78ded327977fc` |
| worker | `2465cc18ef11836081eb00c8bd37f91fdff17e72519fe920c36f8eea0817d7fc` |
| scheduler | `42f788f7d99c8e3e393541a3b0474611ee65d8fea60f3e62e2212ca135c5226e` |

后端版本标记写入 `.deploy-backend-revision=177f9159`，保留原有前端相关 `.deploy-revision`。

## 发布后验收

- 三角色 running、restart=0；app healthy；各容器四个文件 SHA256 与服务器发布源码一致。
- 公网 API 和用户域 `/health` 均 200。
- `/health/ready` 公网保持受限（403）；容器内部 200、`degraded=false`。
- 公网导航 all／rest 无认证请求均 401；容器内确认 GET 静态导航路由已注册。
- 生产 PostgreSQL `SET TRANSACTION READ ONLY` 下，以确认不存在的负数用户 ID 执行五类导航查询，均返回空队列；未用真实学习记录或写入生产测试数据。这不等同于真实用户完整题组端到端验收。
- app／worker／scheduler 发布后最近 5 分钟 ERROR／CRITICAL／Traceback 行数均 0。
- `.env`、Compose、Nginx 模板、证书 SHA256 与发布前完全一致。
- Alembic 保持 `v33_detached_wechat (head)`。

## 回滚

保留 `deploy-{app,worker,scheduler}:before-wrong-navigation-20261130` 镜像标签及 `source-before.tar.gz`。需要回滚时先恢复四个旧源码文件，将旧角色镜像重新标记为 Compose 使用的 `deploy-{role}:latest`，使用生产 Compose `up -d --no-deps app scheduler worker` 替换对应服务并 reload Nginx，再复核三角色与健康接口。无需恢复数据库。回滚后新版小程序导航接口会不可用，必须同时安排客户端兼容版本。
