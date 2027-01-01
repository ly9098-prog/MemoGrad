# web / worker / scheduler 角色拆分部署指南

> 范围更新（2026-12-27）：生产已迁移到单节点 K3s，角色拆分、并发与安全边界继续适用；当前运行、发布与回退见 [operations/README.md](../operations/README.md)。下文 Compose、`deploy.sh`、systemd 与 supervisor 仅保留作旧 Compose 回退或裸机参考。

> 基于 current_task.md P0-4 和 DEPLOY_PLAN.md

## 概述

`PROCESS_ROLE` 将应用拆分为三个独立进程：

| 角色 | 职责 | 默认并发 |
|------|------|---------|
| `web` | HTTP、鉴权、DB 查询、上传 staging、入队 | 生产示例 `GUNICORN_WORKERS=4`；连接预算须通过启动校验 |
| `worker` | 导题 pipeline、PDF/OCR/AI/公式、reaper | 1 |
| `scheduler` | 番茄钟、token cleanup、audit cleanup、staging cleanup | 1 |

> `PROCESS_ROLE=all` 仅允许在开发环境使用，production/cloud_api 校验会拒绝。

---

## 1. 环境变量

```bash
# 每个进程设置对应角色
PROCESS_ROLE=web        # 或 worker / scheduler
DEPLOYMENT_PROFILE=cloud_api
REDIS_URL=redis://app:<redis-password>@redis:6379/0   # 必填；受限 ACL 用户（默认用户已关闭）
REDIS_PASSWORD=<redis-password>                      # 必填；Compose 生成 ACL 文件使用
REDIS_MAINTENANCE_PASSWORD=<redis-maintenance-password>      # 必填；仅注入 redis 容器，供备份/恢复脚本使用，必须与 REDIS_PASSWORD 不同
DATABASE_URL=postgresql+asyncpg://pguser:<db-password>@postgres:5432/postgraduate
```

---

## 2. Docker Compose 回退形态（旧生产）

旧 Compose 回退的实际入口是 `deploy/docker-compose.prod.yml`，三个角色已是独立服务。当前 K3s 清单保留相同的角色边界。**不要按本文件早期版本另建 `app-web` / `app-worker` / `app-scheduler`**，否则会与回退服务并行创建同名角色进程（同一 Redis 队列与锁）。

| 服务 | 角色 | 启动命令 | 端口 |
|------|------|----------|------|
| `app` | web | 镜像 `CMD gunicorn app.main:app`（见 `backend/docker/Dockerfile`） | `127.0.0.1:8000:8000`（仅本机绑定） |
| `worker` | worker | `python -m app.worker_main` | 不发布端口 |
| `scheduler` | scheduler | `python -m app.scheduler_main` | 不发布端口 |

- 角色由入口模块自身写入 `PROCESS_ROLE`（`backend/app/worker_main.py`、`backend/app/scheduler_main.py`），compose 中的 `PROCESS_ROLE` 仅为显式声明与校验用，不是启动入口。
- Redis 已关闭默认用户。业务三角色用受限 `app` 用户；`deploy/scripts/redis_backup.sh` / `redis_restore.sh` 需要 `CONFIG GET`/`BGSAVE`/`INFO persistence`，`app` 已被剥夺这些命令，所以它们改以全权 `maintenance` 用户认证：compose 把 `REDIS_MAINTENANCE_PASSWORD` 注入为 redis 容器的 `REDISCLI_AUTH` + `REDIS_USERNAME=maintenance`，脚本只在命令行传 `--user`，口令不进命令行、日志或备份目录。手工只读排查同理：
  `docker exec deploy-redis-1 sh -ec 'redis-cli --user "$REDIS_USERNAME" DBSIZE'`（不要在命令行传 `-a`）。
- 查看与排障：`bash deploy/scripts/deploy.sh status`（`docker compose ps` + app 健康检查）、`docker compose --env-file backend/.env -f deploy/docker-compose.prod.yml logs --tail=100 worker`。

---

## 3. 独立启动命令

> 本节为可选的非容器运行方式。当前生产使用 K3s Deployment；旧 Compose 回退使用 `docker compose ... up -d` 与 `deploy/scripts/deploy.sh`，systemd/supervisor 仅在裸机部署时使用；示例部署目录与 `docs/project/DEPLOY_PLAN.md` 记录的生产目录不一致，实际路径以服务器部署为准（待运维确认）。worker / scheduler 只接受 `app.worker_main` / `app.scheduler_main` 入口，`python -m app.main` 不是后台角色入口（`app/main.py` 没有 `__main__` 启动逻辑）。

### systemd

```ini
# /etc/systemd/system/2240ai-web.service
[Unit]
Description=2240AI Web (HTTP)
After=network.target redis.service postgresql.service

[Service]
Type=notify
User=2240ai
WorkingDirectory=<deploy-root>/backend
EnvironmentFile=<deploy-root>/backend/.env
Environment=PROCESS_ROLE=web
ExecStart=<deploy-root>/backend/.venv/bin/gunicorn app.main:app \
  -k uvicorn.workers.UvicornWorker -w 2 -b 0.0.0.0:8000
Restart=always

[Install]
WantedBy=multi-user.target
```

```ini
# /etc/systemd/system/2240ai-worker.service
[Unit]
Description=2240AI Worker (Pipeline/OCR/AI)
After=network.target redis.service postgresql.service

[Service]
Type=simple
User=2240ai
WorkingDirectory=<deploy-root>/backend
EnvironmentFile=<deploy-root>/backend/.env
Environment=PROCESS_ROLE=worker
ExecStart=<deploy-root>/backend/.venv/bin/python -m app.worker_main
Restart=always

[Install]
WantedBy=multi-user.target
```

```ini
# /etc/systemd/system/2240ai-scheduler.service
[Unit]
Description=2240AI Scheduler (Cron/Cleanup)
After=network.target redis.service postgresql.service

[Service]
Type=simple
User=2240ai
WorkingDirectory=<deploy-root>/backend
EnvironmentFile=<deploy-root>/backend/.env
Environment=PROCESS_ROLE=scheduler
ExecStart=<deploy-root>/backend/.venv/bin/python -m app.scheduler_main
Restart=always

[Install]
WantedBy=multi-user.target
```

### supervisor

```ini
[program:2240ai-web]
command=<deploy-root>/backend/.venv/bin/gunicorn app.main:app -k uvicorn.workers.UvicornWorker -w 2 -b 0.0.0.0:8000
directory=<deploy-root>/backend
environment=PROCESS_ROLE="web"
user=2240ai
autostart=true
autorestart=true

[program:2240ai-worker]
command=<deploy-root>/backend/.venv/bin/python -m app.worker_main
directory=<deploy-root>/backend
environment=PROCESS_ROLE="worker"
user=2240ai
autostart=true
autorestart=true

[program:2240ai-scheduler]
command=<deploy-root>/backend/.venv/bin/python -m app.scheduler_main
directory=<deploy-root>/backend
environment=PROCESS_ROLE="scheduler"
user=2240ai
autostart=true
autorestart=true
```

---

## 4. 健康检查（旧 Compose 与角色内部探针）

当前 K3s 发布、就绪与 HTTPS 验收见[迁移运行手册](../operations/k3s-single-node-migration.md)。以下命令用于旧 Compose 回退或检查角色内部探针；三个角色的检查方式不同：只有 web 角色监听 HTTP；worker / scheduler 在 compose 中**既无 `ports` 也无 `healthcheck`**，对它们执行 `/health/*` 探针不会成功。

```bash
# web 角色（app 容器，唯一发布端口的角色）
curl -f http://localhost:8000/health/live          # 存活
curl -f http://localhost:8000/health/ready         # 就绪（503 表示不健康）

# 生产内部探针必须带生产域名 Host 头：ALLOWED_HOSTS 生效后裸探针会返回 400
curl -f -H "Host: ${HEALTH_HOST}" http://127.0.0.1:8000/health/live

# worker / scheduler：只做容器状态、进程与日志检查（无 HTTP 探针）
docker compose --env-file backend/.env -f deploy/docker-compose.prod.yml ps
docker compose --env-file backend/.env -f deploy/docker-compose.prod.yml exec -T scheduler sh -c 'kill -0 1'
docker compose --env-file backend/.env -f deploy/docker-compose.prod.yml logs --tail=100 worker
```

> scheduler 的进程存活检查已内置在 `deploy/scripts/deploy.sh`（`do_scheduler_health_check`），`deploy.sh status`/`update-scheduler` 会自动执行；worker 目前没有专用探针，按其日志与队列消费情况判断。`bash deploy/scripts/deploy.sh status` 已包含 app 健康检查与 `docker compose ps`。

---

## 5. 角色约束

| 约束 | 说明 |
|------|------|
| `PROCESS_ROLE=all` 禁止生产 | `_check_process_role()` 会拒绝 |
| web 不初始化 OCR client | 只在 worker 启动 OCR Gateway |
| scheduler 独占定时任务 | token/staging cleanup 只在 scheduler 运行 |
| 共享 Redis | 三角色共用一个 Redis 实例做任务队列和锁 |
| 独立 DB 连接池 | 每角色用自己的 pool size 配置 |

---

## 6. 回滚方案

当前生产回退遵循 [K3s 运行手册](../operations/k3s-single-node-migration.md)。以下仅用于旧 Compose 场景的版本回退；角色拆分没有独立回滚开关（与 `docs/project/DEPLOY_PLAN.md` §2.5 一致）：

1. 先看日志定位：`docker compose --env-file backend/.env -f deploy/docker-compose.prod.yml logs --tail=80 app`（worker / scheduler 换成对应服务名）。
2. 不执行 `docker compose down`，不删除 volume。
3. 回退到上一版本代码与 compose 文件，重新执行 `bash deploy/scripts/deploy.sh update`（app + scheduler），admin 用 `update-admin`；随后 `bash deploy/scripts/deploy.sh status` 复核。
4. 仅单个角色异常时，先重建该角色：`docker compose --env-file backend/.env -f deploy/docker-compose.prod.yml up -d --no-deps worker`（scheduler 同理），再排查。

> 不要把 `PROCESS_ROLE=all` 或 `APP_ENV=development` 当作生产回滚手段：`all` 在受限环境会被配置校验拒绝（`backend/app/services/production_config_validator.py::_check_process_role`），而 `_is_restricted_environment()` 在 `DEPLOYMENT_PROFILE=cloud_api` 下仍返回 True，改 `APP_ENV` 并不能绕过校验。注释掉 `_check_process_role` 之类“临时绕过校验”的做法同样不可取——生产部署画像与安全门禁不得绕过；确需单进程运行，应走单独的授权与配置变更流程，并记录回滚点。

---

## 相关链接

- [[docs/operations/README.md|operations/README]] — 当前部署与运维入口
- [[docs/operations/k3s-single-node-migration.md|k3s-single-node-migration]] — 当前 K3s 运行手册
- [[docs/project/PROJECT_RULES.md|PROJECT_RULES]] — 长期项目规则
- [[docs/project/ROADMAP.md|ROADMAP]] — 现行范围
- [[docs/project/CHANGELOG.md|CHANGELOG]] — 项目变更记录
- [[docs/project/DEPLOY_PLAN.md|DEPLOY_PLAN]] — 部署与运维
- [[docs/project/DEPLOY_CHANGELOG.md|DEPLOY_CHANGELOG]] — 生产发布与部署变更记录
- [[docs/project/DEPLOY_BUGS_HISTORY.md|DEPLOY_BUGS_HISTORY]] — 部署问题与修复记录
- [[docs/project/BUGS_HISTORY.md|BUGS_HISTORY]] — 缺陷历史归档
