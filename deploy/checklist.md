# 22408AI — 上线前检查清单

> 部署前逐项确认，所有项目通过后方可正式上线。

---

## 功能检查

- [ ] 微信登录完整流程（wx.login → token → 自动创建用户）
- [ ] 邮箱验证码登录、自动注册、重发倒计时和错误次数限制正常
- [ ] GitHub OAuth 登录、绑定、取消授权和错误回跳正常
- [ ] 用户可在已验证身份条件下绑定邮箱 / GitHub / 微信，并至少保留一种身份
- [ ] Admin 用户名密码、邮箱 OTP、首登改密和邮箱密码恢复正常
- [ ] 刷题 / 交卷 / 判分
- [ ] 错题本 / 标记掌握 / SM-2 质量评分
- [ ] 复习计划 / 今日待复习列表
- [ ] 学习统计 / Dashboard
- [ ] 题库导入（Excel / PDF）→ 审核 → 入库
- [ ] AI 错题分析 / 学习建议
- [ ] AI 降级正常（DEEPSEEK_API_KEY 为空时仍可刷题）

## 安全检查

- [ ] 所有 API 有认证保护（除 `/auth/login` 和 `/health`）
- [ ] JWT 过期（7天）后处理正常
- [ ] CORS 只包含用户 Web 与 Admin Web 的精确 HTTPS Origin
- [ ] 数据库使用最小权限用户
- [ ] `.env` 不在代码仓库中（已配置 `.gitignore`）
- [ ] Nginx 安全头已配置（X-Frame-Options, X-Content-Type-Options 等）
- [ ] HTTPS 强制重定向已配置

## 环境变量检查

- [ ] `APP_SECRET` 已替换为 64 位随机字符串
- [ ] `DATABASE_URL` 指向生产 PostgreSQL
- [ ] `WECHAT_APP_ID` / `WECHAT_APP_SECRET` 已填写
- [ ] `DEEPSEEK_API_KEY` 已配置（如使用 AI 功能）
- [ ] `PRODUCTION_DOMAIN` / `ALLOWED_HOSTS` / `PUBLIC_BASE_URL` / `HEALTH_HOST` 已配置
- [ ] `USER_WEB_BASE_URL=https://<apex>` 与 `ADMIN_WEB_BASE_URL=https://admin.<apex>` 已配置
- [ ] `AUTH_EMAIL_ENABLED`、SMTP 主机、账号、发件地址和 TLS 模式已核验
- [ ] `GITHUB_CLIENT_ID` / Secret / 固定回调地址已在 GitHub App/OAuth 中逐字一致
- [ ] `CORS_ORIGINS` 已限制为具体域名

## 部署检查

- [ ] 云服务器规格按 Web 并发与数据库连接预算评估；OCR 不在生产运行本地 PaddleOCR
- [ ] 域名已购买并 DNS 解析到服务器 IP
- [ ] apex、`www`、`admin`、`api` 四个主机名指向服务器
- [ ] HTTPS 证书 SAN 覆盖四个主机名，且 `PRODUCTION_CERT_NAME` 与挂载到 nginx `/etc/nginx/ssl/` 的 `.pem` / `.key` 文件名一致
- [ ] 生产已使用固定版本的单节点 K3s（单 server / SQLite / 内置 containerd），`k3s kubectl get nodes` 为 Ready
- [ ] 生产环境 `backend/.env`、`cert/`、`certbot/www/` 由服务器侧维护，不会被本地同步覆盖
- [ ] `/opt/22408-ai` 仅保留最小运行时布局（`deploy/`、`backend/.env`、`cert/`、`certbot/`、`scripts/postgres_backup.py`、`logs/`、`.docker/`），没有源码树、旧备份、测试或本地缓存
- [ ] 禁止将仓库根目录 rsync 到 `/opt/22408-ai` 或使用 `--delete`；GitHub Deploy 只上传 `request.json`、`backend.oci.tar`、`frontend.oci.tar`、`release.py` 到 `deploy/k3s/.generated/actions-*`
- [ ] 更新前已有完整备份，`memograd-backup.timer` 启用且 `/var/backups/memograd-k3s` 有完整备份
- [ ] `sudo bash deploy/k3s/ops.sh status` 与 `sudo bash deploy/k3s/ops.sh health https://api.xzshub.top` 正常
- [ ] 8 个业务 Deployment 就绪、9 个 PVC 为 Bound，业务 Pod 无异常重启
- [ ] 仅在 Schema 变更经审核后显式执行迁移 Job，普通镜像更新不自动迁移
- [ ] 旧 Compose 入口 `deploy/scripts/deploy.sh` 在 `deploy/k3s/.generated/ACTIVE` 存在时被拒绝
- [ ] `/health` 端点返回 `{"status":"ok","env":"production"}`
- [ ] Nginx 反向代理正常工作
- [ ] 日常部署未使用 `docker compose down`、`docker system prune -a` 或清理 Docker/K3s 持久卷

## 小程序端检查

- [ ] `miniprogram/config.js` 的 trial/release `BASE_URL` 为 `https://api.<apex>/api/v1`
- [ ] `DEV` 设为 `false`
- [ ] 微信小程序管理后台已配置 request、uploadFile、downloadFile、WebSocket 的 `api.<apex>` 合法域名
- [ ] `www` HTTPS 请求以 301 保留路径和查询参数跳转 apex
- [ ] apex 只提供用户 Web / `/api/v1`，admin 只提供 Admin Web / `/api/admin/v1`，api 不返回前端页面
- [ ] 小程序提交审核前完成全流程自测

## 性能检查

- [ ] API 首页响应 < 200ms
- [ ] 统计接口响应 < 500ms
- [ ] 数据库连接池不泄露

## 监控检查

- [ ] `/health` 端点可用
- [ ] 请求日志正常输出
- [ ] 错误日志可查看

## 备份检查

- [ ] 每日自动备份脚本已配置
- [ ] 备份保留 7 天
- [ ] 备份恢复流程已验证

---

## 上线后 24 小时关注

- [ ] 服务器 CPU / 内存 / 磁盘使用率
- [ ] API 错误率
- [ ] AI API 调用成功率
- [ ] 数据库连接数
- [ ] 小程序用户反馈
