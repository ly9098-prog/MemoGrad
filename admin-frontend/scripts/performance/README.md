# 工作台性能对照

在仓库根目录查看验收记录：admin-frontend/scripts/performance/REPORT.md。

脚本是 Playwright CLI 的 run-code 异步函数，不属于应用运行代码，不需要新增项目依赖。所有 API 均返回模拟数据；不访问生产服务，也不使用真实账号。

1. 在临时隔离检出中构建对照提交（本轮为 622f59c7c），在当前工作树构建优化版。两端均使用 npm run build，然后分别使用 npm run start -- --port 3014、npm run start -- --port 3013 启动生产构建。
2. 打开独立验证浏览器：playwright-cli -s=dashboard-performance open。
3. 在 admin-frontend 目录运行：playwright-cli -s=dashboard-performance run-code --filename=scripts/performance/dashboard-workbench.js。
4. 每种身份按旧版、新版交替测量 3 次；固定 1440×1000、4 倍 CPU 限速和 365 天数据。输出包含原始样本、请求路径及页面错误。取相同身份、相同阶段、相同指标的 3 次中位数进行比较。
5. 完成后关闭验证浏览器及两份服务，删除仅为本次测量创建且无改动的临时检出。

taskMs 是阶段内 Chromium Performance.TaskDuration 增量，包含脚本、样式、布局与绘制等主线程工作，不是页面加载墙钟时间。longMs 是 PerformanceObserver 记录的超过 50ms 长任务时长之和，不是 TBT；fills 是 Canvas 2D fill 调用次数，不包含缓存图片拷贝及描边。maxFrameMs 包含导航和浏览器调度，不是严格的交互延迟。测试包含轻量监测开销，各阶段均采用同一监测代码。

脚本清除本地两个测试 Origin 的 Web Storage，避免上一身份影响恢复流程。请只对脚本声明的本机端口运行。脚本不清除生产域名存储。

本轮在共享 WSL 环境执行，前后运行可能受其他进程、浏览器缓存、GC 和渲染调度影响，结果不能代替真实用户端 INP/LCP 或生产接口耗时。增加重复次数、使用独占机器与真实数据后可以进一步提高结论置信度。
