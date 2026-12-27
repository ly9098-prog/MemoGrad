# 积分学几何应用公式：标题、章节及逐图复核

更新时间：2026-11-24T17:06:24+08:00

## 已完成

1. 删除生产卡片427–434标题末尾的来源性后缀，标题只保留公式主题。
2. 按用户纠正，将“积分学的几何应用”从“`一元函数积分学`下的分组”提升为“高等数学”下的独立章节目录。分类节点仍为ID 95、`code=integral_geo_app`，`node_type`由`group`改为`chapter`，`parent_id`由5改为1，排序置于`一元函数积分学`之后。
3. 删除上一轮误建的公式筛选标签（标签ID 7、`code=integral_geo_app`）及其8条卡片关联。当前标签接口只保留原有6个筛选标签。
4. 重新打开用户提供的全部8张原图，逐项对照当前生产内容，复核14个主要公式和对应22个公式块；未发现系数、绝对值、平方、导数、自变量或积分上下限抄录错误。

8张卡片全部保持`published`，当前版本为5。公式、适用条件、说明、内容哈希和原发布时间均未改动。标题清理阶段生成了8份v4快照；标签删除后另生成8份v5快照，使最新版本不再包含误建标签。章节纠正阶段不改变其余397张公式卡、其他分类、原有标签和关联。纠正过程为章节更新、误建标签删除各增加1条审计记录，并为8张卡片的元数据更正各增加1条审计记录。

## 逐图复核结果

| 卡片 | 内容 | 核对重点与结论 |
|---|---|---|
| 427 | 平面图形面积：直角坐标与极坐标 | 绝对值、极坐标的1/2、积分上下限与原图一致。 |
| 428 | 绕x轴旋转体体积：圆盘法 | πy²(x)及dx一致；用dV表示体积微元，不照抄手写笔记中的ΔV记号。 |
| 429 | 绕y轴旋转体体积：柱壳法 | 2π、半径x、高度|y(x)|及0≤a<b条件一致。 |
| 430 | 绕定直线旋转体体积 | 分母(A²+B²)^(3/2)、距离因子的平方、|Af′(x)−B|均一致；已注明垂线与曲线至多一个交点。 |
| 431 | 平面曲线弧长与弧微分 | 根号内分别为1+(y′)²、(x′)²+(y′)²、r²+(r′)²；与原图等价。 |
| 432 | 绕x轴旋转曲面侧面积 | 半径分别为|y(x)|、|y(t)|、|r(θ)sinθ|；均乘相应ds，未误用体积式；参数式x′(t)≠0条件保留。 |
| 433 | 已知平行截面面积求体积 | dV=A(x)dx与V=∫A(x)dx一致。 |
| 434 | 平面曲边梯形的形心坐标 | x̄的分子为∫xf(x)dx；ȳ的分子含1/2；两个分母均为∫f(x)dx，与原图最终结论一致。 |

这里的“一致”指公式数学意义一致：原图中的y、y(x)、f(x)，撇号与带下标导数，以及dx与排版后的直立微分符号，按各自定义核对。卡片保存最终公式及必要微元式，没有把原图中的每行推导、示意图、例题和手写批注都作为单独公式保存。形心卡额外显式列出分母代表的区域面积S，是原图中∫f(x)dx的等价辅助定义。

适用条件已核查：柱壳法限定x≥0；极坐标面积按同一射线上的非负极径计算且不重复扫过；形心式要求f≥0、面积大于0；侧面积表示母线旋转生成的几何侧面，不包含底面，需避免重复扫面。部分连续可导条件比原图的简写更明确，属于充分条件说明，没有改变公式。

## 关键公式的数学交叉核验

- 斜轴旋转：令K=A²+B²，点到轴距离ρ=|Ax+Bf(x)+C|/√K，沿轴投影长度微元为|Af′(x)−B|dx/√K。代入dV=πρ²dℓ，得到原图的K^(3/2)分母和绝对值因子。
- 极坐标弧长：由x=r cosθ、y=r sinθ，有(x′)²+(y′)²=r²+(r′)²；绕x轴的旋转半径为|y|=|r sinθ|，得到原图对应侧面积式。
- 形心：对区域0≤y≤f(x)积分，∫₀^f(x) y dy=f²(x)/2，因此ȳ的分子必须带1/2。

先前15项代表性数值检查已通过；此次公式内容未改动，不把重复跑同一组样例当作新的证明。逐图复核、上述关系核验和生产回读构成本轮证据。

## 验收

- 8个公网公式详情均返回HTTP 200，标题不含来源后缀，且不再带误建的公式标签。
- 公网标签接口只返回原有6个标签，不再返回“积分学的几何应用”。
- `GET /api/v1/formulas/catalog?subject_code=math2_high_math`中，ID 95作为“高等数学”的直接子节点出现，名称为“积分学的几何应用”，`node_type=chapter`、`available_count=10`；它已从“一元函数积分学”的子分组中移除。
- 聚合“数学”目录同样把ID 95作为章节展示，计数为10；`GET /api/v1/formulas?chapter_id=95&subject_code=math2_high_math`和`subject_code=math`均精确返回180、181、427–434共10张已发布卡片。
- 从公网回读的22个LaTeX公式块全部通过KaTeX严格渲染；内容与修改前逐字段一致。
- 生产独立回读确认ID 95为章节、标签ID 7不存在、关联记录为0、章节内10张卡片均已发布。427–434当前均为v5，最新8份快照的`tags`均为空；其他397张卡片、其他132个分类、其他标签及其关联指纹均未改变。
- 小程序现有`updateChapters()`从目录的`subject.children`构建章节选择器，`onChapterSelect()`用数字ID请求`chapter_id`；后端`_validate_chapter()`要求该ID必须是`node_type=chapter`且直接隶属于学科。此次只更新生产数据，无需改动或发布前后端代码。未执行微信真机操作，不将API验证表述为真机验收。

## 备份与证据

- 标题修改前备份：`<backup-dir>/formula-geometry-review-20261124-IXwzSW/before.dump`，SHA256为`6c5bdce26daa201ae06c3574ce73b5016cfe576e51d987f093b20378262c5258`。
- 章节纠正前备份：`<backup-dir>/formula-chapter-fix-20261124-L8hHl5/before.dump`，SHA256为`15c06fc9b1b0258fa2ee9d7466ebd0071a325e23296dfd8cd57f6d6a18958370`；审计表单独备份的SHA256为`445226996936e1cd91f491564577a2363eacd9a025d346c2924b90b7d7fe2dfb`。备份目录已设置700权限，`pg_restore -l`读取通过。
- 章节纠正按“默认只预检、`--apply`写入”执行；重复运行维护脚本返回`already_applied`，未产生重复变更。
- [逐图复核记录](evidence/integral-geometry-review-2026-11-24/image-audit.json)
- [更新结果](evidence/integral-geometry-review-2026-11-24/update-result.json)
- [公网公式回读](evidence/integral-geometry-review-2026-11-24/public-readback.json)
- [独立数据库验收](evidence/integral-geometry-review-2026-11-24/database-verification.json)
- [章节纠正预检](evidence/integral-geometry-chapter-fix-2026-11-24/dry-run.json)
- [章节纠正结果](evidence/integral-geometry-chapter-fix-2026-11-24/apply.json)
- [公网章节与筛选验收](evidence/integral-geometry-chapter-fix-2026-11-24/public-verification.json)
- [最终数据库回读](evidence/integral-geometry-chapter-fix-2026-11-24/database-verification.json)
- [幂等检查](evidence/integral-geometry-chapter-fix-2026-11-24/idempotency-check.json)
- [维护脚本](evidence/integral-geometry-chapter-fix-2026-11-24/fix.py)
- [元数据版本同步预检](evidence/integral-geometry-chapter-fix-2026-11-24/metadata-v5-dry-run.json)
- [元数据版本同步结果](evidence/integral-geometry-chapter-fix-2026-11-24/metadata-v5-apply.json)
- [元数据版本幂等检查](evidence/integral-geometry-chapter-fix-2026-11-24/metadata-v5-idempotency.json)
- [元数据版本同步脚本](evidence/integral-geometry-chapter-fix-2026-11-24/sync_versions.py)
