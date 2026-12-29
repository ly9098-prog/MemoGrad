# 小程序包体与媒体副本检查 · 2026-12-29

## 范围与结果

基线是 5962 工作树的 UI 提交 `1cb472933f6b666ebb26218587a99b9a038d0ec4`。修改前确认相关 Orca 会话已结束、工作区与暂存区干净；本次保持 detached HEAD，没有创建或切换分支，没有提交、推送、预览上传或发布。

核对目录为 `/mnt/d/workspace/postgraduate-ai/miniprogram`（Windows：`D:/workspace/postgraduate-ai/miniprogram`）。该副本的五张装饰图片仍是旧版，未包含 5962 已完成的资源优化。它的 180 个媒体文件合计 **428,185 字节**；更新这五张图片后为 **192,953 字节 / 188.4 KiB**，减少 **235,232 字节 / 54.9%**。所有媒体文件均与 5962 按内容逐字节一致。

没有单个媒体文件超过 200 KiB，失败原因是聚合大小。本机开发者工具 `app.asar` 中 `checkImageAndAudioSizeLimit` 遍历编译包匹配扩展名的文件、累计字节后比较 `total / 1024 < limit`，默认 limit 为 200。项目现有 190 KiB 聚合预算不变，保留约 11.6 KiB 的开发者工具规则余量。

## 主包数字与口径

截图的“本地代码 7451 KB、主包 2546.9 KB”和“上次预览/上传 4651 KB”属于不同统计口径及时间点，不能直接比较成运行包增长。Windows 审计时主包原始文件共 2,655,573 字节，其中 1,985,914 字节被已有打包规则排除；按照 `packOptions.ignore` 计算的主包源码为 **669,659 字节**。原始计数未纳入 node_modules，包含测试、脚本等开发文件；这解释了大部分本地显示与打包口径的差额，不声称精确重现截图当时的数字。

检查器统计的是过滤后的源码字节，不模拟微信编译、压缩、依赖裁剪或编译器注入。因此下表不是新的预览/上传包体，也不能替代开发者工具最终质量重扫。截图可见部分分包列表不是完整清单，两个目录的 app.json 均配置 12 个分包，且内容一致。

没有新增排除规则、隐藏扫描文件、关闭质量检查或删除开发文件；现有按需注入、插件配置、AppID、本地配置和业务代码保持原状。

## Windows 副本前后对比

单位均为字节；这是按当前打包规则过滤后的源码目录审计。

| 包 | 更新前 | 更新后 | 变化 |
| --- | ---: | ---: | ---: |
| 主包 | 669659 | 669659 | 0 |
| agreement | 17890 | 17890 | 0 |
| dashboard | 134774 | 134774 | 0 |
| pomodoro | 338835 | 338835 | 0 |
| account | 74305 | 69724 | -4581 |
| animation | 210319 | 210319 | 0 |
| exam | 863997 | 785142 | -78855 |
| export | 125622 | 125622 | 0 |
| formulas | 1156630 | 1024954 | -131676 |
| knowledge | 229110 | 229110 | 0 |
| plan | 39008 | 39008 | 0 |
| productivity | 240234 | 240234 | 0 |
| study | 1590478 | 1570358 | -20120 |
| 合计 | 5690861 | 5455629 | -235232 |
| 图片和音频合计 | 428185 | 192953 | -235232 |

5962 源码资源此前已经优化，本次源码包字节不变：主包 677,460 字节、study 1,564,067 字节、formulas 1,025,518 字节，媒体 192,953 字节。Windows 仍有历史运行时代码差异，本次仅同步五张图片，未覆盖无关业务修改；因此两个目录的包源码计数没有强行做成一致。

## 媒体更新与备份

复用 5962 已有 JPEG / PNG；保持原文件名、引用、宽高比和透明 PNG 的用途，没有再次压缩源资源，没有切换到本地 WebP。

| 资源 | 更新前字节 | 更新后字节 | 尺寸变化 |
| --- | ---: | ---: | --- |
| notifications/flight.jpg | 10452 | 5871 | 460×221 不变 |
| paper-list/assets/answer-sheet.png | 97646 | 18791 | 320×320 → 256×256，保留透明度 |
| folio/bg-bamboo.jpg | 53224 | 9732 | 756×1344 → 360×640 |
| folio/bg-celadon.jpg | 100362 | 12178 | 756×1344 → 360×640 |
| wrong-book/hero-landscape.jpg | 28433 | 8313 | 960×540 → 400×225 |

更新前备份并校验 SHA-256，更新时再次检查目标未被并发修改；备份位置为 `/mnt/d/workspace/.memograd-backups/5962-package-media-20261229T094829Z/`。目录内保留五张原图、`manifest.json`（路径、字节、尺寸、前后哈希）和 `comparison.png`。备份在小程序目录外，不会进入包体。已检查解码、宽高比与前后对照图；没有将这种检查视作微信真机像素或清晰度验收。

## 回归机制

扩展现有 `miniprogram/tests/test-main-package-size.js`，支持指定真正用于开发者工具的目录、JSON 字节报告和 `--compare-media` 内容对比。比较会拒绝缺失、额外和同字节数但不同内容的媒体；仍使用目标自己的 app.json 与项目打包配置执行原有预算。

```bash
# 5962 根目录：检查工作树
node miniprogram/tests/test-main-package-size.js

# 检查 Windows 副本，并确保它的打包媒体内容与工作树一致
node miniprogram/tests/test-main-package-size.js /mnt/d/workspace/postgraduate-ai/miniprogram --compare-media

# 输出机器可读报告
node miniprogram/tests/test-main-package-size.js /mnt/d/workspace/postgraduate-ai/miniprogram --compare-media --json
```

在既有 `test-package-quality.js` 内补回归，不新增或遗漏 CI 测试入口。覆盖一致内容、同大小旧内容、缺失、额外、空集合、指定外部目录、外部目录超限及无效参数；测试采用临时目录、合成数据和明确断言。新增测试先因缺少校验函数失败，补实现后通过；实际 Windows 副本在同步前准确报出五个差异，同步后通过。

## 验证与待验收

- 5962 和 Windows 副本的主包/分包/190 KiB 聚合媒体预算均通过；180 个媒体逐字节一致，最大单个媒体为 18,791 字节。
- `node tests/test-package-quality.js` 通过，包括新增副本与命令行回归、KaTeX 上传语法及既有分包依赖检查。
- 配置解析 28 项、渲染不变量 47 项、7 个夹具中的 108 项渲染回归通过。
- 原生编译：5962 的 75 个 WXML/WXS、101 个 WXSS 通过；Windows 副本的 75 个 WXML/WXS 同样编译通过。
- 最终 7 个相关定向脚本共 102 项通过，无失败、无跳过；其中 4 项原生模板／浏览器布局测试通过，覆盖 320／375／430px 场景。首轮因未提供浏览器和编译产物而跳过的分支已显式配置本机现有工具后完成。
- 另行发现未修改的 `test-formula-reader-layout.js:443` 仍要求 `.fl-mode-tab` 至少 44px，与既有 UI 提交的 40px 控件不符；该测试及对应样式均未被本次修改。此脚本保留为已有失败，不修改已确认界面来迁就旧断言。
- 最终开发者工具界面质量重扫与真机验收待完成。CLI 返回 `CLI_TOKEN_AUTH_ERROR`，需要已配置的访问令牌；没有绕过访问控制、修改安全设置或执行预览/上传。Linux Orca 的 Computer Use 缺少 AT-SPI 依赖，未借此接管用户前台窗口。
- 以上包体字节不冒充编译后上传结果。
- 知识库 build 完成；`check --strict` 因 177 个已有本地断链失败，锚点错误为 0。逐条核对这 177 个链接的源文本均已存在于 HEAD，本次没有删除它们的目标文件，新报告没有新增断链；没有为通过检查修改无关历史资料。`git diff --check` 通过。

图谱核验使用 Verify 级别的 `practice-performance-5962` 项目，索引代次为 `2026-12-27T09:54:56Z`。预算函数完成符号定位、双向调用和源码核对；覆盖检查提示项目配置已变化，脚本与部分资源目录被排除，因而这些部分使用当前配置、完整文件遍历、二进制解码与源码直接核验，没有把图谱结果当作资源审计完整性的证明。

## 外部核实

- [微信官方：代码包体积优化](https://developers.weixin.qq.com/miniprogram/dev/framework/performance/tips/start_optimizeA.html)：分包、资源和无用代码处理，说明默认及显式忽略之外的工程文件会进入打包。
- [微信官方：项目配置](https://developers.weixin.qq.com/miniprogram/dev/devtools/projectconfig.html)：核对 packOptions.ignore / include 及开发/上传无依赖过滤开关的含义。
- 外部搜索连接器启动失败，未把搜索失败或不相关 GitHub 结果当作规则依据；200 KiB 聚合比较额外由本机安装的微信开发者工具检查实现核实。
