# MemoGrad 邮件 Logo

来源：小程序首页使用的 miniprogram/assets/icons/memograd-mark.svg。

memograd-mark.png 为原 SVG 的 144×144 PNG 导出，保留原图形和配色，邮件显示尺寸为 36×36。仅导出资产时使用已有 Sharp，后端运行时不增加依赖。通过 CID 内联发送，不访问外部图片服务。

从仓库根目录更新：

    node -e "require('./admin-frontend/node_modules/sharp')('miniprogram/assets/icons/memograd-mark.svg').resize(144,144).png().toFile('backend/app/assets/email/memograd-mark.png')"
