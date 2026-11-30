# 结果报告字体

参考代码指定 Inter 和 JetBrains Mono。使用 Google Fonts 官方发布的Latin WOFF2 字符子集（通过官方 CSS API 的 text 参数生成，覆盖 ASCII、间隔号和破折号），以 data URI 打包在 styles/practice-report-fonts.wxss，运行时无需网络字体请求。中文继续使用系统中文字体。

官方资源：https://fonts.google.com/specimen/Inter 与 https://fonts.google.com/specimen/JetBrains+Mono 。均为 SIL OFL 1.1，许可证附于本目录。CSS 使用 Report 前缀以限定页面作用域，官方返回的字体文件本身未经本地修改。

字体由 app.wxss 注册，名称限定为 Report Inter / Report JetBrains Mono，仅结果报告选择使用；避免将字体数据通过页面 @import 编译进已接近预算的 study 分包。主包其余页面的字体声明保持原样。
