# MemoGrad 官网入口与双前端发布计划

状态：已于 2026-12-27 16:56（Asia/Shanghai）完成官网登录页闪屏修复发布，发布版本 `2b6ae1f28`（测试脚本修正 `d3b869c61`）。本次仅更新 web 和 admin，现有后端、任务进程、数据库、Nginx 配置、证书与 DNS 未改动。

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

## 五、本次执行记录

- 生产文件预检确认 `web` 与 `admin` 源码对应 `origin/main` 的 `4bf6b84b8`。本次同步了前端发布文件、Nginx 模板、Dockerfile 和 Compose 配置，并在同步后校验文件哈希。
- 回滚备份位于服务器 `/root/memograd-deploy-backups/welcome-20261226-222033`，包含原前端镜像标签 `deploy-web:rollback-20261226-222033`、`deploy-admin:rollback-20261226-222033`、原网关配置和覆盖前源码。
- 首次构建发现服务器历史部署遗留了仓库已删除的 `admin-frontend/src` 旧组件，干净执行 `npm ci` 后因旧组件引用旧依赖而失败。已单独备份原 `src` 到上述目录的 `admin-src-before-cleanup.tar.gz`，仅按当前提交对齐并清理该目录中的 17 项历史残留，未删除上传资源、`.backend_cache`、证书或数据卷。
- `admin-frontend/Dockerfile` 和 `deploy/docker-compose.prod.yml` 新增可选 `NPM_CONFIG_REGISTRY` 构建参数，默认仍使用官方 `https://registry.npmjs.org`。本次服务器构建显式使用 `https://registry.npmmirror.com`，依赖安装由长时间停滞缩短至约 17 秒。
- `web` 与 `admin` 均以干净依赖层重新构建并串行替换，网关随后重建加载新模板。`deploy-web-1`、`deploy-admin-1`、`deploy-nginx-1` 重启计数均为 0，其余五个容器保持运行。
- 公网验收通过：根路径与查询参数保留、`www` 深链跳转、主域官网与学习工作台、管理端根路径进入登录页、API 域隔离、模型与字体资源、通知图片反向代理、`/health/live` 及 `check-auth-domains.py` 全部检查。桌面与 390×844 移动端浏览器验证 3D 首屏加载、切幕和移动端渲染，无页面、控制台或资源请求错误。

## 六、2026-12-27 官网弱网与切幕稳定性修复记录

- 发布版本为 `456c5f6c5af4d6acc60168d05b31626389775d57`，提交前通过 79 项官网单元测试、`bake:welcome --check`、官网 ESLint 和差异格式检查。本次只同步 `admin-frontend/next.config.ts`、`src/app/welcome`、`public/models`、`public/welcome` 与 `scripts/welcome`，并在服务器逐项校验关键文件 SHA-256。
- 线上服务器当时另有较新的 Compose、Dockerfile 与 Nginx 配置，覆盖运行时可靠性、协议版本和 AI 代理超时；本次完整保留这些文件，没有同步或回滚，也没有重建 Nginx。部署只构建并串行替换了 `web` 与 `admin`。
- 回滚备份位于 `/root/memograd-deploy-backups/welcome-20261227-162018`，包含发布前的 `deploy-web:rollback-20261227-162018`、`deploy-admin:rollback-20261227-162018`、原 Nginx 模板与渲染配置、覆盖前源码和容器/镜像状态。发布前镜像 ID 为 web `sha256:a21d3d1479d1fdce21e9c6dac25936c5d9ae576e13faa15db32588ba71da83c5`、admin `sha256:8e803b9d6af82de0a2e0fefd1c71cd222f9a4a43c5e817b260cc450dde2e14f9`。
- `web` 镜像成功完成 Next.js 16.4.6 生产构建，`deploy-web-1` 于 16:21:59 启动，镜像 ID 为 `sha256:11d0e6c0ca0bdb7c7d8be1e7c173348b41c8fedbf0df81753489ed2e55a56a45`；`admin` 复用同一新前端构建层，`deploy-admin-1` 于 16:22:26 启动，镜像 ID 为 `sha256:faa6cbd8d85e241a048a7bc610f4e4443a37d3c0631ac11c16849db76852d27c`。两个容器均可响应，重启计数均为 0，其余服务保持运行。
- 公网验收通过：根路径 307 到 `/welcome` 并保留查询参数、HTTP 与 `www` 301 到主域、登录回跳、管理端根路径到 `/dashboard`、API 域 404 隔离、`/welcome/help` 与管理端登录页 200、18 项 `check-auth-domains.py` 检查全部通过。CSP 全路由允许 WebAssembly；`frog-poses.bin?v=3` 返回 `Content-Encoding: gzip`，线上传输 2,636,029 字节并正确解压为 3,781,124 字节；模型与三张预览/兜底图均为 200。
- Chromium 1280×800 验证线上首幕 3D 就绪、第二幕动作包就绪、第三幕“按住加速”、第四幕切换并翻页到“专项刷题”，控制台错误与失败网络请求均为 0。iPad 真机频闪仍待设备复测。

## 七、2026-12-27 官网跳转登录页闪屏修复记录

- 发布版本为 `2b6ae1f28bfbc5e28e9db5a4ad620be3b43a2cc0`，测试脚本修正为 `d3b869c611a40d3d6ebd0d8f853d070a81dcda20`。提交前通过 41 项登录与认证单元测试、生产构建、相关 ESLint 和差异格式检查；修正后的浏览器脚本使用 `noWaitAfter` 兼容生产环境绝对登录地址。
- 修复将官网登录入口改为 Next.js Link，等待登录路由时保留当前官网画面；认证背景迁入随认证布局加载的 CSS Module，返回官网后不残留深色背景。本次只同步 `BUGS_HISTORY.md`、`admin-frontend/README.md`、认证布局、官网首屏组件和导航回归脚本，并校验 SHA-256。
- 线上在本次发布前 16:47 已有其他分支更新的 `web`/`admin` 镜像，本次先确认相关文件无冲突再发布，并完整保留其 Compose、Dockerfile 与 Nginx 配置。回滚备份位于 `/root/memograd-deploy-backups/welcome-20261227-165255`，原镜像标签为 `deploy-web:rollback-20261227-165255`（`sha256:5c50b449cdfd73b9785c4a3dedce6c6082996b690bfa7c7ff26ed6401ee39c2a`）和 `deploy-admin:rollback-20261227-165255`（`sha256:e2efe5a0f26e07d1a342b312b02e881a26397bde36d221a209a67bd7a244229c`）。
- `deploy-web-1` 于 16:54:24 启动，镜像 ID 为 `sha256:a24bfb5f2dd82a89df95f42d2d65b55b9b28b11cfb1911b4158c70be63d109c8`；`deploy-admin-1` 于 16:54:32 启动，镜像 ID 为 `sha256:0c3dc180a0ba7cbde9bb85c620d83c1113dbd38bced1ed1c2c40a0a950174466`。两个容器及 Nginx 重启计数均为 0，健康检查和 18 项认证域检查通过，Nginx 模板哈希保持发布前的 `0d88c3ac64c5b50da616b91573d209516771357de8c90cddc79f88637b82bdc9`。
- 公网验收通过：根路径跳官网、`www` 深链、管理端入口、官网与登录页 200、动作包 gzip 响应头均正常。Chromium 桌面与触屏平板延迟登录请求时分别采样 66、67 帧，未出现网格或空白，全程仅一次主文档请求；覆盖历史返回、无 JavaScript 登录首屏及 3D 就绪后的登录切换，无页面脚本错误。WebKit 因本机运行库问题未完成，iPad 真机仍需复测。
