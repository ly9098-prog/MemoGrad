# 生产库 408 公式卡内容修订记录（2026-11-25）

> 范围：生产库 `formula_cards.exam_scope = 'exam408'` 的 135 张已发布卡片。
> 本次实际修订 71 张；其余 64 张逐项复核后未改动。
> 生产入口：`<production-host>:<deploy-root>`，数据库 `deploy-postgres-1` / `postgraduate`。

## 1. 修订依据

按用户提供的官方推荐教材清单核对：

- 数据结构：严蔚敏《数据结构（C 语言版）》（清华大学出版社）及配套习题。
- 计算机组成原理：唐朔飞《计算机组成原理》（高等教育出版社）；袁春风《计算机组成与系统结构》（清华大学出版社，近年真题口径参考）。
- 操作系统：汤小丹《计算机操作系统（第 4 版）》（西安电子科技大学出版社）。
- 计算机网络：谢希仁《计算机网络（第 8 版）》（电子工业出版社）。

审校中同时使用出版社书目页、RFC（IPv6、TCP、HTTP）、IEEE 754 资料和高校课程资料交叉核对；逐卡证据 URL 保存在本地 `artifacts/formula408/revisions_*.json` 的 `evidence_urls` 字段中，未写入生产库。

## 2. 修订口径

- 公式块只保留 KaTeX 可解析的数学表达式，不加 `$...$` / `$$...$$`。
- 描述性英文变量名中文化，例如 `front/rear`、`buildHeap`、`AdjMatrix/AdjList`、`average/worst/best`、`ExtraSpace`、`passes`、`line/block_number`、`MissRate/MissPenalty`、`frame_number/page_size`、`TotalLength/Header/Payload`、`Pure/Slotted ALOHA`、`bandwidth`、`bias`、`disp`、`base/limit/offset`。
- 中文出现在数学模式时统一放入 `\text{}`，例如 `T_{\text{周转}}`、`\text{队头}=\text{队尾}`。
- 保留国际通用缩写和固定协议名（CPU、CPI、MIPS、IC、AMAT、TLB、VPN、PFN、EA、PC、RTT、BDP、SNR、TCP、UDP、IP、MAC、GBN、SR、ALOHA、CIDR、MTU、rwnd、cwnd、inode、VFS、SPOOLing、DMA、RISC/CISC 等），并在 `symbol_notes`/`conditions` 中给出中文释义。
- `secondary_conclusions`、`error_tips` 继续使用 JSON 数组字符串格式；`formula_blocks` 每个最多 8 项。

## 3. 重点纠错

- `365 网络性能指标与四类时延`：时延带宽积由错误的“带宽 × RTT”改为教材口径“传播时延 × 带宽”；补充总时延、吞吐量公式，并明确 TCP 管道容量估算的差异。
- `397 B 树的插入、删除与高度约束`：补齐 m 阶 B 树最少孩子数、根结点特例和不含失败叶结点口径下的高度上下界。
- `316 定点数编码与表示范围`：修正“n 包含符号位”只适用于有符号编码的边界，补齐原码/反码范围。
- `318 IEEE 754 单精度与双精度`：`\text{ bits}` 改为“位”，`bias` 中文化，补非规格化数公式。
- `419 ALOHA、CSMA 与令牌传递`：补纯 ALOHA/时隙 ALOHA 一般吞吐量与最大值，修正令牌传递“碰撞少”的表述。
- `371 CRC 与海明码`：补 CRC 余数公式，明确生成多项式最高/最低位必须为 1，精确表述海明码检错/纠错能力。
- `382 IPv4 首部与分片`：补片偏移、分片数据上限和非最后一片 8 B 长度约束。
- `293 循环队列判空判满与长度`、`347 CPU 调度评价指标`、`358 页式、段式与段页式地址转换`、`351/352 信号量`：英文变量名与下标中文化，并补齐指针/信号量/地址转换的符号说明。

## 4. 执行方式

- 生产 PostgreSQL 备份：`<backup-dir>/postgraduate_postgres_20261124_203224.dump`，22.5 MB，SHA-256 `fb72d52be181f055e71f66f6510e813dbace6a6584a8fd55a9ba52ba968956c4`；Redis RDB 备份 `redis_20261125_043229.rdb`（36 KB）。
- 修订前对 71 张目标卡的完整行快照：`artifacts/formula408/rollback_cards_full.json`（含后续补修的 310 号卡）。
- 服务器证据目录：`<backup-dir>/formula408-20261125/`（修订稿、修订前后导出、71 张回滚快照、应用脚本）。
- 在 `deploy-app-1` 内通过 SQLAlchemy 单事务写回；每张卡加行锁、校验 `version`/`updated_at` 未变化后更新。
- 每张卡写入 `formula_card_versions`（action=`update`，`edited_by=1`，edit_reason 注明“408 公式卡内容审校…”）和 `audit_logs`（action=`formula.content_revision`）。
- `status` 保持 `published`；`published_at` 不变；`content_hash` 仅在有公式块变化时按相同算法重算。

## 5. 验收结果

- 135 张卡全部仍为 `published`，408 目录/列表公开 API 返回 135 张。
- 71 张目标卡的每个变更字段与合并修订稿逐项一致；64 张未修订卡的内容字段与修订前一致。
- 135 张卡的全部公式块与文本行内公式通过生产同源 KaTeX（小程序 `katex.min.js`）解析，0 错误；小程序 `prepareContentHtml` / `prepareFormulaBlocks` 对 135 张卡全部通过。
- 数据库写入 73 条 `formula_card_versions` 与 73 条 `formula.content_revision` 审计记录（71 张卡；315、382 号卡各因排版微调再更新一次）；无唯一约束冲突。
- app/worker 近 15 分钟日志无 traceback/critical/fatal/unhandled/exception。
- 公开详情 API 抽查 `293`、`299`、`347`、`365`、`382` 均返回修订后的字段。

## 6. 回滚

1. 优先从完整备份恢复：`<backup-dir>/postgraduate_postgres_20261124_203224.dump`。
2. 若只需回滚 71 张卡，可用 `artifacts/formula408/rollback_cards_full.json` 按 `id` 恢复原字段，并补写版本/审计记录。
3. 本次未执行数据库迁移、未改代码、未重建容器、未部署小程序。

## 7. 未决口径

- 出版社样章/纸质教材未能逐页 OCR 核对；B 树高度公式按“不含失败叶结点”的层数口径书写，若采用计入失败叶结点的口径需调整。
- IPv4 `/31`、`/32` 的可用地址数属于特殊场景，卡片已标注“按题意处理”。
- 时延带宽积与 TCP 管道容量（带宽 × RTT）是两种口径，卡片已明确区分。
