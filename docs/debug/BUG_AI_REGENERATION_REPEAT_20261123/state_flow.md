# AI 复盘重新生成

旧结果→生成中→校验成功且内容有变化→替换。无变化/校验失败/频次拒绝→保留旧结果并返回原因，force_regenerated=false。既有generation marker避免轮询把旧缓存当新生成。
