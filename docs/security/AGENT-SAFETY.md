# Agent Safety Policy

1. 禁止未经授权删除重要文件。
2. 禁止未经授权修改 LICENSE、SECURITY.md。
3. 禁止修改 GitHub Actions 安全工作流。
4. 修改依赖必须说明原因。
5. 禁止执行 git push --force。
6. 禁止直接向 main 分支提交代码。
7. 禁止未经人工确认执行破坏性数据库迁移。
8. 删除目录、批量删除文件必须先获得人工批准。
9. 不得通过 git reset --hard、git clean -fd 等命令绕过文件保护。
10. 所有重要修改必须保留可审查的 Git diff。

---

关联 Wiki：[[docs/INDEX.md|项目文档索引（Wiki）]]
