# MemoGrad 官网入口与双前端发布计划

状态：仅完成本地配置和验证，待明确授权后执行。范围为 web、admin 和 nginx。保留现有后端、任务进程、数据库、证书与 DNS。

## 一、目标环境与入口

- 服务器基线取自 Git 中删除前的 `32c23c767^:docs/project/DEPLOY_PLAN.md` 第 1 节。历史生产目录为 /opt/22408-ai，域名 xzshub.top，4 核、3.6 GiB 内存、40 GB 磁盘。发布人先从受控运维记录核对主机、SSH 指纹和线上 Compose 工作目录。README 的 /opt/memograd 是示例。若部署目录、项目名或挂载不符，先核实差异。
- 以 deploy/docker-compose.prod.yml 和服务器 backend/.env 为准。确认 PRODUCTION_DOMAIN、PRODUCTION_CERT_NAME、HEALTH_HOST、双端 Web Origin 与证书 SAN 覆盖范围。web 和 admin 共享 admin-frontend 构建上下文，分别监听宿主机回环端口 3001、3000。

| HTTPS 请求 | 预期结果 |
| --- | --- |
| xzshub.top/?ref=launch | 307 到 /welcome?ref=launch，官网 200 |
| www.xzshub.top/任意路径 | 301 到主域同路径，保留查询参数。根路径再跳官网 |
| admin.xzshub.top/ | 307 到同域 /dashboard，未登录继续走管理端登录流程 |
| api.xzshub.top/ | 404，API、静态资源和 WebSocket 按原规则工作 |
| 主域 /login、/settings | 307 到 /account/login、/account/settings，保留查询参数 |
| 主域 /dashboard、/practice、/questions、/welcome/help | 直接进入原路由，保留原访问控制 |

## 二、发布前准备

1. 记录候选提交和文件清单。核对官网页面、Theatre 时间轴、组件、package.json、锁文件、Next 配置、public/models 和 public/welcome 均已纳入交付，尤其检查未跟踪的 GLB、WebP 和音频。先在本地通过前端全量测试、生产构建及 Nginx 路由检查。
2. 在确认的服务器项目根目录执行以下预检。核对线上服务健康、剩余磁盘、内存和回滚镜像空间，记录两个前端的容器 ID、镜像 ID、镜像标签及 Nginx 版本。为运行中的前端镜像各打一个带时间戳的回滚标签，备份原模板、渲染后的 default.conf 和拟覆盖的前端源文件到构建目录外。

```bash
cd /opt/22408-ai
dc() { docker compose --env-file backend/.env -f deploy/docker-compose.prod.yml "$@"; }
dc config --quiet
dc ps
dc images
df -h .
free -h
dc exec -T nginx nginx -t
```

3. 逐文件比对线上版本，先预演同步。以仓库根为源、生产项目根为目标，使用 .deployignore 和审核后的相对路径清单，仅同步 admin-frontend 的发布文件与 deploy/nginx/nginx.conf.template。禁止 --delete、整仓覆盖、同步密钥、backend/.env、cert、数据库、备份、node_modules 和 .next。核对远端文件校验和。

## 三、串行更新

每步确认成功再继续。选择低峰窗口，预告前端容器切换及网关重建时可能短暂中断。

1. 先用同版 Nginx 一次性容器预检新模板。显式指定 envsubst 的变量名单，保留 Nginx 运行时变量。使用临时配置，避免入口脚本写入线上共享的 nginx_config 卷。

```bash
dc run --rm --no-deps --entrypoint sh nginx -ec '
  envsubst "\$PRODUCTION_DOMAIN \$PRODUCTION_CERT_NAME" < /etc/nginx/templates/default.conf.template > /tmp/route.conf
  echo "events {} http { include /tmp/route.conf; }" > /tmp/check.conf
  nginx -t -c /tmp/check.conf
'
```

2. 在服务器会话中按受控配置导出 HEALTH_HOST。先执行 `bash deploy/scripts/deploy.sh update-web`，确认 web 启动，带主域 Host 请求 127.0.0.1:3001 根路径和 /welcome，核对 307、200 和模型资源。再执行 `bash deploy/scripts/deploy.sh update-admin`，带管理域 Host 请求 127.0.0.1:3000 根路径及 /login，核对 307、200。两个构建串行执行。脚本的健康检查和 reload 警告须人工复核，失败即停止。
3. 两个上游就绪后执行 `dc up -d --no-deps --force-recreate nginx`，让入口脚本重新渲染模板并解析新容器地址。单独 reload 只会读取已有配置。随后运行 `dc exec -T nginx nginx -t`、`dc ps` 和 `bash deploy/scripts/deploy.sh status`。

## 四、验收与回滚

- 逐项核对上表的首跳 Location、最终状态和重复参数。检查 HTTP 升级 HTTPS、www 深链、登录回跳、两端工作台以及 API 域隔离。运行 `python3 deploy/scripts/check-auth-domains.py xzshub.top`。用生产 Host 在内部核验 /health/live 和 /health/ready。
- 桌面及手机通过主域访问官网。核对 /welcome 的 CSP 允许 WebAssembly、普通业务页策略保持原样，模型与 Next 静态资源正常加载。验证首屏动画、四幕切换、登录注册、开始刷题和静态降级页面。观察 10 分钟，记录 HTTP 5xx、资源 404、浏览器报错和容器重启次数。
- 出现跳转循环、登录异常、官网无法加载、持续 5xx 或健康检查失败时停止推进。仅网关问题可先恢复原模板并重建 nginx。需要完整回滚时，将备份的前端镜像重新标记为各自原 Compose 镜像名，恢复对应源码及原模板，逐个执行 `dc up -d --no-deps --no-build --force-recreate web` 和同样的 admin 命令，再重建 nginx，复验原入口与健康检查。记录版本、时间、失败原因与恢复结果。全程保留数据卷，不执行数据库迁移、全栈停机或镜像清理。
