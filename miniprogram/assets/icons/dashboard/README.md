# Dashboard icons

The chevron and trend SVGs in this directory are derived from
[Lucide](https://lucide.dev/icons/chevron-right) and use the official
`chevron-right`, `trending-up`, and `trending-down` paths with Lucide's
24x24 viewBox and round stroke caps. The chevron rotates in WXSS for
expanded/collapsed states. They are distributed under the ISC license in
[LICENSE](./LICENSE).

## 深入分析 · Ant Design TwoTone

These three SVGs are from the iconfont Ant Design TwoTone collection, fetched
from https://www.iconfont.cn/api/collection/detail.json?id=53219 on 2026-12-29.
Collection: https://www.iconfont.cn/collections/detail?cid=53219
Upstream: https://github.com/ant-design/ant-design-icons

The three rows use three of the home page's existing TwoTone color pairs, so
the icons stay in the same visual language without sharing one color family.

| Local file | Library name | Iconfont ID | Purpose | Outline / fill |
| --- | --- | --- | --- | --- |
| analysis-project.svg | ProjectTwoTone | 46154995 | 科目表现（柱状对比） | `#19745D` / `#93DCC1` |
| analysis-dashboard.svg | DashboardTwoTone | 46154944 | 记忆效率（仪表） | `#3B6C96` / `#A2CBF0` |
| analysis-experiment.svg | ExperimentTwoTone | 46155027 | AI 诊断（实验烧瓶） | `#A96926` / `#FFD094` |

Original 1024×1024 paths are retained; only metadata and the two fills were
adjusted to the home page's green, blue and warm-orange TwoTone pairs for 24×24
display. The home page uses BookTwoTone, BulbTwoTone, CalculatorTwoTone,
ClockCircleTwoTone, CompassTwoTone, FileTextTwoTone, FireTwoTone, FlagTwoTone,
FolderOpenTwoTone, HourglassTwoTone, ThunderboltTwoTone, BellTwoTone,
UserOutlined, BuildTwoTone, HddTwoTone, LayoutTwoTone and CloudTwoTone; none of
the three icons above repeats them. The Ant Design icons use the MIT license in
[LICENSE-ANT-DESIGN.txt](./LICENSE-ANT-DESIGN.txt); the existing Lucide assets
retain their separate ISC license.
