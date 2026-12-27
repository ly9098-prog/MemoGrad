# 登录玻璃圆盘素材接入（2026-11-19）

用户确认将提供的 `disc-glass-clean.png` 替换现有CSS圆盘。原图位于用户给定的 `Doubao/chats/2026-11-17/new-chat-2/miniprogram-login/assets/`，本轮只读取原图，未改写。原图SHA256与派生资产hash见证据 asset-report.json。

## 实现

- 将原600×600／311694字节PNG通过临时目录sharp0.34.5优化为320×320／17192字节（16.8KiB）PNG；保留透明外缘、原宽高比及玻璃高光／纹理。采用Lanczos3、PNG palette64、dither0、compression9、effort10；项目没有新增依赖或修改lockfile。
- 路径 `miniprogram/assets/images/login/disc-glass-clean.png`；使用原生image、aspectFit，绝对定位填满原圆盘。最大目标430px屏幕下圆盘约216px；三档实际截图已看，保留清晰独立Logo，位图只承载玻璃材质。
- 移除旧圆盘边框、before／after同心圆、高雾化渐变、backdrop-filter及叠加内阴影。素材自身带边缘与折射，避免重复绘制。
- 三道环形水纹改为一道低对比度缓慢流动光纹，持续12秒往返，只改变光纹transform／opacity；Logo不动，页面左上／右下独立绿色光晕的位置与参数不变。
- 继续复用现有discMotionActive及loading暂停，无JS改动；减少动态效果时隐藏光纹但显示素材，减少透明度时隐藏素材／光纹／光晕并回退到纯色圆盘。

## 验证

- 原生wcc／wcsc：WXML1入口、WXSS1入口+1导入通过。
- 一轮三档批量视觉检查（320×568、390×844、430×932）与共12条交互／动效记录通过；图片正常加载、无横向溢出、缺图、console／pageerror，Logo中心对齐且不随光纹移动，旧双重边缘不再生成。
- 勾选、三份协议、访客入口、loading、error、pending、开发入口均保持既有行为；隐藏／加载暂停光纹，减少动态／透明度回退通过。
- 登录相关81/81；渲染回归31/31；package-quality、全app compileall／约定Ruff、任务diff检查通过。
- 原媒体172.8KiB，加入后189.6KiB，低于190KiB源码门禁；剩余408字节，不降低或绕过预算，原生开发者工具实际包体扫描仍待验收。
- 当前全量Node为2814通过／1失败；唯一失败为test-study-plan-save.js的API地址断言（期望localhost，实际https://xzshub.top）。从git archive导出未修改HEAD基线并复跑，得到同样失败；与本轮纯WXML／WXSS／PNG无关，不擅改学习计划或环境配置，不声称全量通过。
- 主agent按review-agent完成完整只读差异审查：No findings。无独立或跨模型审查。

证据目录 `docs/frontend/evidence/login-disc-image-2026-11-19/`：asset-report.json、native-check.json、round-1/login-check.json、三档截图、node-tests.log、login-tests.log、render-regression.log、package-quality.log、baseline-comparison.json、review.json。浏览器预览采用原生编译WXML和合成数据，不替代微信开发者工具完整运行、Android／iOS真机和真实认证接口验收。

## 交付

已提交 `ce833539`：`fix(miniprogram): 使用玻璃圆盘素材并收敛光纹`，仅本轮三个路径，作者lmh，无AI attribution，本轮路径干净。保留共享工作区数据库治理／CI等并行变更与原有暂存状态；用户原图未改，临时sharp工具不进入项目。docs／prompts沿用ignored策略。不推送／部署／生产操作。
