# AI 复盘重新生成

wrong-detail-ai-regeneration → /ai/error-analysis → prepare_analysis跳过缓存 → execute_locked_analysis → provider_invocation（同prompt低temperature）→ grounding_repair_outcome / valid_analysis_outcome → 持久化。恢复入口/recover最终也调用analyze_error；频次保护应在拿到生成租约后、provider前统一执行。

联网核验：Reddit检索HTTP403；StackOverflow页面为Human verification；GitHub搜索返回的唯一结果无关，未用于结论。Redis官方EVAL文档确认脚本原子执行：https://redis.io/docs/latest/commands/eval/ 。OpenAI官方schema确认低温度更确定、高温度更随机，不保证回答必然不同：https://github.com/openai/openai-openapi/blob/master/openapi.yaml 。后续方案以本地代码与可执行回归为依据，不套用无关案例。
