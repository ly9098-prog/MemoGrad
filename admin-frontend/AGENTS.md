# Web / Admin 补充规范

本目录共用用户 Web 与 Admin 工程，遵循根 `AGENTS.md`。修改登录、协议、Docker 构建或发布配置前，先读[客户端协议版本与登录发布检查](../docs/operations/client-consent-release.md)。用户登录请求与协议页共用 `src/lib/auth/consent-versions.ts`；`NEXT_PUBLIC_USER_AGREEMENT_VERSION`、`NEXT_PUBLIC_PRIVACY_POLICY_VERSION` 是构建参数，必须与目标发布 SHA 及后端有效配置核对，不能只改运行时环境。协议过期须清除同意状态并提示刷新后重新阅读确认，不自动换版本重试。`/account/login` 和 Admin `/login` 的身份域及验收分开；发布需记录实际登录和受保护页面结果。

<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->
