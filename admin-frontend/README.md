This is a [Next.js](https://nextjs.org) project bootstrapped with [`create-next-app`](https://nextjs.org/docs/app/api-reference/cli/create-next-app).

## Getting Started

First, run the development server:

```bash
npm run dev
# or
yarn dev
# or
pnpm dev
# or
bun dev
```

Open [http://localhost:3000](http://localhost:3000) with your browser to see the result.

You can start editing the page by modifying `app/page.tsx`. The page auto-updates as you edit the file.

界面字体使用 `src/app/globals.css` 中的系统字体回退栈，没有加载 Geist 或独立字体包。公式组件使用 KaTeX，根布局引用其样式及配套数学字体；这些字体不是可删除的闲置资源。

生产镜像默认从官方 npm 源安装依赖。服务器网络较慢时，可在构建前设置 `NPM_CONFIG_REGISTRY`，生产 Compose 会将该值传入 Dockerfile 的依赖安装阶段。

## Theatre.js 动效设计

项目已安装 `@theatre/core@0.7.2` 与 `@theatre/studio@0.7.2`，用于适合的高保真动效设计。

- 适用：作品集或产品发布页首屏的 3D 飞掠、复杂时间线与落版编排。
- 不适用：期待一句话生成 UI 或配色版式，以及悬停、弹窗等普通 UI 微交互。遇到这些需求应先说明边界，并沿用现有设计系统与动效实现。

开发环境访问页面时附加 `?theatre=1` 会动态初始化 Theatre Studio；不附加该参数或运行生产构建时不会加载编辑器。制作完成的 Theatre 状态需导出为 JSON 并随动效代码提交，运行时由 `@theatre/core` 加载。

### MemoGrad 官网

访问 [本地官网](http://localhost:3002/welcome)，滚轮和编号使用同一个 Theatre.js 播放头，相邻两幕约 1.7 秒，跨幕最长 3.6 秒。第二幕可试做四科例题；第四幕可滚动或点选切换四张小程序界面，继续下滚到达页脚。播放键可连续播放或暂停，手机触屏保留连续滑动。减少动态效果、视口高度不超过 510px 或 WebGL 2 不可用时使用静态海报，保留试题和界面切换。常见问题位于 [/welcome/help](http://localhost:3002/welcome/help)。

iPad 上单击播放可连续巡演，单击编号可直达该幕。在舞台上单指竖滑至少 28 个 CSS 像素后松手，每次前进或后退一幕，第四幕按小程序预览逐页切换。最后一页继续上滑可进入页脚。

在 [Studio 模式](http://localhost:3002/welcome?theatre=1) 打开 `MemoGrad Milk Frog`，八个 Sheet 由同一个 RAF 驱动：

- `Welcome`（20 秒）：Camera 负责运镜，Scenery 控制章节、光照、字幕和场景透明度，Frog 控制奶蛙倾身、点头、转向和目光，belly 轨道在 4.29–5.48 秒把捧肚平滑变为托腮，Review 编排错号翻转、抽卡与转场，Phone 控制手机姿态、反光和换屏。前 2 秒入场，四幕落点为 2、6、10、14 秒，手机界面落点为 14、16、18、20 秒。12 秒时，卡片与手机必须在同一构图位置侧对镜头，正反向播放均以此帧交接。
- `Ambient → Idle`（8 秒循环）：控制呼吸、眨眼、漂浮、星光和钟表，停在章节落点时继续播放，显式暂停时和主时间轴一起停止。指针偏移和普通 UI 交互不写入时间轴。
- `Ambient → Run`（8 秒循环）：第三幕的 `stride` 线性走完 20 个左右步周期，`bank` 只控制身体侧倾，常规疾跑保持机位和远山固定，`dip` 在步态上叠加低头、晃肩和回正。`public/models/run.glb` 使用 16 个跑步姿态（Basis 和 step01–step15）及独立的 dip 形态键。Blender 第 17 帧衔接首帧，第 18 帧是比例自检用的站姿，不导出。Stride 动画同时包含形态键和 FootLeft、FootRight 脚底定位点；形变法线、接触阴影、跑道及树列随同一播放头更新，跑道与树列每步态周期前进 4.5 个场景单位，分别以 9 和 18 为周期循环。显式暂停时一起停止。 加速按钮独立于奶蛙点击热区，按住 2.4 秒从每秒 2.5 个步态周期升至 4.1 个，松开最多 0.8 秒恢复。累计额外步程以 4 个周期取余；不改章节或彩蛋速率，失焦、切幕或触发翻滚时终止加速。
- `Showcase → Stance`（12 秒）：第二幕停稳后自动循环。先托腮，3.25–4.5 秒松手并交臂，8.32–9.62 秒回到托腮。`arms` 的 0、1、1.5、2 依次对应 ponder、unlock、weave、crossed；`poise` 和 `nod` 让挺身、点头与手臂错时。打招呼和大笑期间暂停展示，大笑权重淡出待机姿势，结束后接回原姿态。
- `Trip → Tumble`（4 秒）：第三幕停稳后，右下角的小图标短暂展开“连点奶蛙试试”，每次加载页面仅主动提示一次，发现彩蛋前也可通过悬停或键盘聚焦查看。单击后等待 420 毫秒再进入手机预览，期间再次点击奶蛙则触发彩蛋。播放中忽略重复点击，结束后恢复疾跑；切幕或切到后台会取消等待并复位。Blender 第 20、24、28、32 帧分别对应 flail（失衡）、brace（扑地）、curl（蜷身）、push（撑起）。网页以 `pose` 混合这四个形态键，起身经 step02 收臂后接回当前步态，`pitch` 和 `roll` 控制前扑与侧滚，`follow` 控制跟拍，`lag` 使跑道和树列减速后重新接入循环，不移动章节播放头。
- `Reaction → Greeting`（1.2 秒）：点击奶蛙时依次眨眼、点头、回弹、亮星。不抢占主镜头。
- `Laughter → Chuckle`（15.4 秒）：第二幕 800 毫秒内再次点击，按参考视频的时码捧肚、仰头、弯腰、抱头并恢复触发前的展示姿态。`hands` 从 0（捧肚）经 1（抬手）到 2（抱头），在 7.17–8.365 秒保持抱头，`jaw` 和 `open` 独立控制张口和睁眼。`public/welcome/laugh.mp3` 保留了视频的完整原声音轨（含开头约 1.8 秒和结尾约 1 秒的静音），仅用户连点时播放。声音可关闭；连点不叠音，离开当前幕或切到后台停止播放。
- `Power → Pout`（5.8 秒）：第一幕按下电脑右下角的红色开关，指示灯变暗，屏幕内推近，奶蛙低头垂眼、撇嘴挂泪后复原。重复按压不抢播，切幕即复位。
- `Desk → Comet`（1.64 秒）：点击第一幕鼠标，星星沿弧线飞向绿色对勾；键盘的按压波纹由 `Keys` 的 `_KEY` 坐标和顶点着色器控制。

四幕均有与镜头投影对齐的按钮，支持鼠标、触屏和键盘：点击电脑屏幕进入书房，第二幕保留自然眨眼与待机视线，不追踪鼠标，点击奶蛙打招呼，点击跑步的奶蛙或复习卡进入小程序预览，在加速按钮上按住鼠标、触屏或聚焦后按住空格或回车加速，点击手机循环换屏。首幕悬停透镜只在指针进入时取样局部帧缓冲，卡片到手机的波纹由 `Scenery.room` 控制，支持逆播。

在 Studio 导出项目状态至 `src/app/welcome/welcome.theatre.json`。调整落点时同步修改 `timeline.ts`；增减轨道时同步修改 `score.ts`。运行 `npx vitest run src/app/welcome/timeline.test.ts` 验证落点、转场、待机循环和订阅释放。

首次进入时，Theatre.js 的前 2 秒入场以 1.8 倍速播放。直接访问 `#subjects` 或 `#features` 分别进入第二幕或第四幕，刷新动画页会清除这两个锚点并从第一幕开始。首屏优先加载 `public/welcome/desk-preview.webp`、书房和 `public/models/frog-desk.glb`，静态模式使用 `desk-poster.webp`。更新首幕构图时同步更新两张图。

替换 `public/models/frog.glb` 后运行 `npm run bake:welcome`，随原模型一起发布 `frog-desk.glb` 和 `frog-poses.bin`。前者包含第一幕、按开关和托腮所需的身体形态，后者补齐其余形态。动作包下载期间可以打招呼，完成后开启抱胸和连点大笑。动作包失败后回退到完整 GLB。

第二幕动作包结束加载后以低优先级请求跑步模型，直接进入第三幕时立即请求。入场结束后，`preparation.ts` 在浏览器空闲时间逐项编译、上传纹理与预绘制角色，下一幕资源优先。空闲预算不足时继续等待，连续渲染占满主线程时每 100 毫秒最多让出一帧。单个 GPU 操作执行后，队列按耗时退避 16–100 毫秒。

第四幕静止时预热队列继续工作，上传完成后才开放对应预览，队列清空后结束调度。离开可见区域、切到后台时暂停准备，卸载时取消待办任务。提前绘制每次只处理一个网格，使用零面积裁剪避免改写页面画面，并恢复可见性、视口与裁剪状态。

第四幕和静态降级页共用 `public/welcome/{desk,practice,exam,report}.webp`。当前预览按主分支 `9a3f3b408` 的首页、专项练习、试卷列表、练习结果页 WXML/WXSS 和示例数据渲染，不是真机截屏。更新时输出带透明圆角的 1137 × 2184 WebP（3 倍图，每张小于 300 KiB），同步修改 `timeline.ts` 的 `previewUrl` 版本号，运行 `npx vitest run src/app/welcome/quality.test.ts` 检查资源规格。第四幕独立控制绘制分辨率，静止时暂停生产环境帧循环，纹理到达或交互时唤醒。

- Blender 源文件保留骨架、细分和形态键。网页导出仅包含 10 个角色网格，局部原点在两脚之间，Y 向上。独立预览默认托腮；加载时 `placeFrog` 重置各网格的预览变换，由 Theatre.js 驱动转轴和形态键，不重复播放骨骼动画。脚底阴影 Contact 留在场景文件中。

- Window 为屏幕模板；Keys、Mouse、Power、Indicator 独立于 Console。Smile、Feet、Contact、Eyes、LeftPupil、RightPupil、Lids 为独立部件，眼球转轴需与模型球心一致。Droop 与 Smile 控制垂眼和撇嘴，Tear 为独立泪珠。
- 四个展示形态键与基础姿态共用拓扑。Blender 第 120、137、145、152 帧可分别检查托腮、松手、绕过前臂与抱胸。托腮用 `Smile.calm` 和 `curious`，抱胸用 `Smile.grin` 和 `content`。眼圈和双瞳必须同步导出这两组形态键，眼圈还包含颜色变化。网页用 `stanceWeights` 的下巴权重混合表情，进入大笑时随待机权重一起淡出。
- Frog 的基准姿势为托腮，前三个变形目标依次为 belly、reach、grip，位置和接触阴影一起插值。保留 `extras.targetNames`：slump 对应第一幕低头；cavity 与 Laughter 的收嘴权重互补；shrug、spine、forearms 分别控制耸肩、脊柱弯曲和前臂跟随。
- arch、fold 是相对捧肚姿势的仰笑、俯笑修正，按手掌离开腹部的进度淡出。Laughter 第二个变形目标跟随 fold，避免低头时嘴角穿模。头部轮廓烘焙在 Frog 中，眼睑、眼球和口腔共用 `world.ts` 的 face 转轴；修改托腮、俯笑或抱头的头型时，同步校准面部缩放、旋转与偏移。
- `frog.ts` 的 `laughPose` 从 Chuckle 的原始时码计算姿态。Feet 首个目标 crouch 只弯曲腿部，脚底与 Contact 固定；若重做屈膝幅度，需同步校准躯干下沉量。

#### 四幕 3D 交付规范

第二幕镜头稳定后，`room-cache.ts` 只缓存 Study 和 Books 的颜色与深度。奶蛙、接触阴影、钟表指针和交互效果继续实时绘制。可见缓存区域超过 200 万像素时直接绘制，离开第二幕释放缓存。`clay.ts` 的躯干着色器要求闭合且朝外的网格、相对位置与法线形变、RGBA 顶点色形变，每顶点的有效骨骼权重集中在前两个分量。替换角色后运行 `npx vitest run src/app/welcome/quality.test.ts` 并核对六秒落点、抱胸和大笑姿势。

第三幕的书本、档案柜是形体和明暗参考。统一入口为 `src/app/welcome/quality.json`，不在不同机位独立调整材质。修改参数后在本目录运行 `npm run bake:welcome` 更新模型，再运行 `npm run bake:welcome -- --check` 和 `npx vitest run src/app/welcome`。

- 几何：面板倒角为最短边的 16%，上限 0.115 场景单位；键帽为 12%。平面保留直线段，细分集中在倒角、转角和轮廓。表盘和太阳一圈 192 段，山脊用 384 段连续曲线。模型各节点小于 65536 个顶点。
- 光影：使用同一组左上主光、天空与地面反射色。道具在 `scripts/welcome/props.mjs` 中按曲面切线生成法线并将光照烘焙至线性顶点色，不重复打光。角色和手机外壳用同一预设实时打光，角色形变同步更新法线和接触阴影；`bake:welcome` 只重新烘焙道具，不改角色。屏幕纹理不染色。玻璃反光、键帽波纹与指示灯仍由交互驱动。
- 资产：`scripts/welcome/bake.mjs` 从已提交的 `study.glb` 读取未改动部分。参数化节点的 `extras.clayBase` 指明要保留的顶点和索引前缀；后续网格整段重新生成。不要跨前缀重新排序、合并节点或删除 `_KEY` 属性。新导入的外部模型须先匹配锚点和坐标系，再烘焙。
- 构图：第二、三幕在横屏按可见文案与按钮内容的实际右边界预留空白，竖屏保留上下分区。验收时检查 2、6、10、14 秒落点和 12 秒转场交接，以及首幕静态海报。

## Learn More

To learn more about Next.js, take a look at the following resources:

- [Next.js Documentation](https://nextjs.org/docs) - learn about Next.js features and API.
- [Learn Next.js](https://nextjs.org/learn) - an interactive Next.js tutorial.

You can check out [the Next.js GitHub repository](https://github.com/vercel/next.js) - your feedback and contributions are welcome!

## Deploy on Vercel

The easiest way to deploy your Next.js app is to use the [Vercel Platform](https://vercel.com/new?utm_medium=default-template&filter=next.js&utm_source=create-next-app&utm_campaign=create-next-app-readme) from the creators of Next.js.

Check out our [Next.js deployment documentation](https://nextjs.org/docs/app/building-your-application/deploying) for more details.
