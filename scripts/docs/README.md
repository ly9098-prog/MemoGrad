# Docs tooling

`kb.py` is a zero-dependency Python 3.11+ tool for the Markdown knowledge base.

```bash
python3 scripts/docs/kb.py build
python3 scripts/docs/kb.py stats
python3 scripts/docs/kb.py search "OCR 纠错"
python3 scripts/docs/kb.py search "sessionStorage" --area frontend --json
python3 scripts/docs/kb.py list --area auth
python3 scripts/docs/kb.py check --strict
```

`build` writes only to `docs/_meta/`:

- `catalog.json`
- `search-index.json`
- `catalog.md`
- `health.md`
- `agent-index.md`

The search reads Markdown content live, so no full-text copy is persisted. `check`
separates project-local broken links from third-party research artifacts under
`wiki/`, `projects/`, and Apple HIG evidence paths. Links to untracked files that
are excluded by `.gitignore` (typically `*/evidence/` screenshots and JSON
captures) are reported as `local_evidence` with a `present` flag; they do not
fail `--strict`, but missing entries are listed under `health.md` so evidence
that was never archived stays visible.
