# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Stack

delegated: Next.js 16 App Router with React 19 and strict TypeScript, matching the repository's locked Admin stack and keeping the user Web deployable as a separate frontend.

## Users

MemoGrad users preparing for the Chinese postgraduate entrance exam, with initial focus on 408 computer-science subjects. They already use the WeChat miniprogram for practice and review and need a browser entry for account setup, identity management, and continuity with the same user ID and learning history.

## Product Purpose

Provide a passwordless user Web entry where people can register or sign in with email verification or GitHub, bind WeChat and email identities to one ordinary-user account, review which identities are active, and safely manage email changes, unlinking, and sign-out. Beyond the account surface, the Web now includes a learning workbench (`/dashboard`), a practice flow (`/practice`: random, sequential, smart, knowledge-point focus, and wrong-question redo), and a wrong-question book (`/mistakes`: stats, filters, detail, batch mastery, and redo). The 408 exam-paper/mock-exam flow, today's review page, pomodoro, export, and AI diagnosis remain miniprogram-only.

## Positioning

One MemoGrad account can move across GitHub on the Web, verified email on both Web and miniprogram, and WeChat inside the miniprogram while retaining the same numeric user ID and learning data. Identity linking is explicit and consent-based; matching an email address never silently merges accounts.

## Operating Context

The Web is served from `xzshub.top`, the Admin from `admin.xzshub.top`, and the miniprogram API from `api.xzshub.top`. The browser and Admin use host-only refresh cookies and separate identity domains. The user Web calls the same FastAPI backend as the miniprogram and exposes the account surface plus the Web learning workspace (`/dashboard`, `/practice`, `/mistakes`, `/formulas`, `/knowledge-graph`); it does not expose the miniprogram-only exam-paper, review, pomodoro, or export flows.

## Capabilities and Constraints

- Passwordless registration and login through verified email OTP or GitHub OAuth.
- WeChat is available through the existing miniprogram; the user Web can bind or unlink it only after a verified WeChat handoff.
- GitHub identity is keyed by GitHub's stable numeric user ID; its email is not treated as a verified local login identity.
- Email OTP is six digits, expires after five minutes, can be resent after sixty seconds, and is invalidated after three wrong attempts.
- Binding is allowed only from an authenticated account and is rejected when the identity belongs to another user.
- At least one usable login identity must remain. Security-sensitive changes invalidate prior sessions.
- Agreement and privacy acceptance are required before a new account is created, with document versions recorded.
- No ordinary-user password and no self-service account merge.
- The Web learning workspace covers practice, wrong-question management, and the learning dashboard only; 408 exam papers/mock exams, today's review queue, pomodoro, export, and AI diagnosis are not part of the Web scope.
- Product copy and flows are in Simplified Chinese.

## Brand Commitments

The established product name is MemoGrad. The miniprogram uses a calm mint and deep-green study desk palette, an MG mark, restrained glass-and-water material, and plain, direct Chinese copy. The user Web's unauthenticated entry reuses the Admin sign-in atmosphere and control language, while staying deliberately minimal: a dark blue-gray surface, a single restrained glass card, one wordmark, the GitHub action, the email form, and the required agreement control. It omits in-card product logos, explanatory subtitles, mode tabs, and persistent security notes. The GitHub action uses GitHub's official unmodified white Invertocat asset. The authenticated account, settings, dashboard, practice, mistakes, formulas, and knowledge-graph pages keep the calmer light Mint study-desk world for continuity with the miniprogram.

## Evidence on Hand

- Existing miniprogram login and home implementations under `miniprogram/pages/login/` and `miniprogram/pages/home/`.
- Confirmed domain, identity, session, OTP, and Admin lifecycle decisions in `prompts/tasks/current_task.md` in the primary workspace.
- Backend multi-identity implementation under `backend/app/models/user_auth.py`, `backend/app/api/v1/auth_email.py`, and `backend/app/api/v1/auth_oauth.py`.

## Product Principles

1. Keep one account and one learning history when identity methods change.
2. Make every identity-link and security side effect explicit before it happens.
3. Prefer recoverable, standard account controls over hidden automation or account merging.
4. Keep browser, miniprogram, and Admin security domains visibly and technically separate.
5. Let the account and learning surfaces feel like the existing MemoGrad study desk; keep the deeper study ritual (exam papers, review queue, pomodoro) in the miniprogram.

## Accessibility & Inclusion

All interactive controls must be keyboard reachable and have visible focus states. Status cannot rely on color alone. Forms provide explicit labels, actionable errors, reduced-motion support, and mobile layouts suitable for one-handed use.

## 2026-11-29：普通用户小程序关联

允许用户在 Web 发起、验证已有身份并明确同意，在小程序证明微信身份后统一账号。以小程序原用户 ID 为主，迁移安全且不冲突的 Web 登录方式和学习记录；冲突、未知数据或在途任务阻止整次操作。禁止按邮箱等线索静默合并，不提供覆盖式合并。完成后旧会话撤销，Web 重新登录；解绑不恢复原 Web 账号。此显式流程替代历史“无自助合并”范围，管理账号关联仍是独立权限映射。

## 2026-11-29：登录与安全操作简化

用户确认个人中心不再设置独立的“敏感操作验证”区域。当前有效 Web 会话与一次性滑块确认后自动继续账号操作，避免重复验证已有邮箱/GitHub。新邮箱归属验证码、第三方实际授权、最后登录方式保护和账号统一同意/冲突检查保留。普通用户可在当前学习账号设置、修改和删除登录密码，不创建另一用户。此前“无普通用户密码”和“所有操作必须验证已有身份”的描述以此确认和当前实现为准。

## 2026-11-29：账号关联边界修复（本地实现）

已具有小程序来源、历史合并或解绑记录的普通用户账号，禁止再次作为来源向其他微信账号迁移整份历史数据；不提供自动拆分或覆盖式换绑。解除微信仅移除登录方式，操作前明确说明记录仍在当前账号。修复后解除的微信身份再次登录须主动确认创建新空账号，不自动恢复旧归属。首次合并由用户明确选择双端共用的昵称。管理员权限映射保持独立。实现与尚未发布的状态见 `docs/auth/ACCOUNT_BINDING_BOUNDARIES_2026-11-29.md`。
