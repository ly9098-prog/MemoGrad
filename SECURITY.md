# 安全策略 / Security Policy

## 支持范围

安全修复优先面向 `main` 分支和最新稳定版本。历史版本不保证获得回补；部署前请检查最新发布说明，并使用仍受支持的依赖版本。

Security fixes prioritize the `main` branch and the latest stable release. Backports to older releases are not guaranteed.

## 私密报告漏洞

请通过本仓库的 [Report a vulnerability](https://github.com/ly9098-prog/MemoGrad/security/advisories/new) 提交私密报告。维护者需先启用 GitHub Private vulnerability reporting，该入口才可用。

如果入口不可用，请在公开 Issue 中仅请求开启私密报告渠道，不要附上漏洞细节、利用代码、凭据或用户数据。待私密渠道可用后再提交完整报告。

Use GitHub's **Report a vulnerability** to report security issues privately. If private reporting is unavailable, open an issue requesting a private reporting channel without disclosing vulnerability details, exploit code, credentials, or user data.

建议报告包含：

- 受影响的版本或提交、组件及运行环境。
- 使用测试数据的最小复现步骤，以及预期行为和实际行为。
- 漏洞影响、所需权限，以及经过脱敏的日志或截图。
- 可选的修复建议或补丁。

Please include the affected version, component, environment, minimal reproduction using test data, impact, and sanitized evidence. Suggested fixes are welcome.

## 协调披露

请在维护者确认和修复前避免公开可利用的细节。响应与修复时间取决于影响程度和维护资源，本项目不承诺固定时限。

测试应限定在自己拥有或明确获授权的环境中，避免影响在线服务或访问他人数据。若发现已泄露的凭据，请只报告位置和类型，不要验证凭据或在报告中重复粘贴。

Please coordinate disclosure with the maintainer. There is no guaranteed response or remediation deadline. Test only in environments you own or are authorized to assess; report exposed credentials by location and type without using or reproducing them.

## 凭据泄露处置 / Credential incident response

一旦发现 secret 被提交到 Git，即使后续提交删除了它，也必须按“已泄露”处理：

1. **先轮换，再清理历史**：立即更换对应凭据，并撤销相关会话或 Token；不要先花时间重写历史而让凭据继续有效。
2. **确认影响范围**：分别在开发、预发布、生产、CI、监控和第三方平台核对是否复用了同一值；不要把 secret 原文粘贴到 Issue、聊天或提交中。
3. **清理 Git 历史**：使用备份镜像和 `git filter-repo` 等工具在隔离克隆中处理，随后协调协作者重新克隆并 force-push；public 仓库还应假定旧提交已被复制，历史清理不能替代轮换。
4. **验证与防复发**：运行 `gitleaks`、仓库 `quality_gate` 测试和 CI secret scan；在 GitHub 开启 Secret Scanning 与 Push Protection，并在 pre-commit 阶段阻止 `.env`、私钥和高熵凭据。

可用本地命令（不要把报告文件提交到仓库）：

```bash
gitleaks detect --source . --config .gitleaks.toml --redact --report-format json --report-path /tmp/gitleaks.json
gitleaks protect --staged --config .gitleaks.toml --redact
```

当前仓库的 CI 还会扫描已跟踪文件的当前内容；历史提交的清理需要维护者单独授权和执行。
