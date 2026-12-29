# 知识库元数据

本目录存放自动生成或归档的维护数据，不是业务正文。

## 生成文件

| 文件 | 用途 |
|---|---|
| `catalog.json` | 正文 Markdown（不含 `_meta/` 生成文件）的机器目录：路径、标题、目录、生命周期、权威级别、摘要、标题层级、主题、更新日期 |
| `search-index.json` | 检索元数据（标题/摘要/标题层级/标签），不复制正文 |
| `catalog.md` | 按目录分组的可读全量目录 |
| `health.md` | 断链、锚点失配、研究资料断链、本地未入库证据链接（含本工作树缺失列表）、超长文、重复标题、生命周期与目录分布 |
| `agent-index.md` | 给 Agent 的最小阅读集、主题 MOC 与 canonical 文档清单 |

重新生成：

```bash
python3 scripts/docs/kb.py build
python3 scripts/docs/kb.py check --strict
```

不要手工编辑上面五个生成文件；修改 Markdown 后重新生成。

## 归档

- `history/INDEX_2026-11-04.md`：重构前的 25KB 文档总索引，仅用于追溯。

旧索引中有用的逐篇清单已由 `catalog.md` 接管。当前人工入口是 [README](../README.md) 与 [INDEX](../INDEX.md)。
