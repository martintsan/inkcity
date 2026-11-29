# Ink City — Roadmap

现状：v0.0.1。管线（fetch → prep → build → publish）与引擎（three.js toon + ink +
程序化立面）已跑通，Portofino demo 可交付。本路线图按「先修观感硬伤 → 再补工作流
→ 再上保真度」排序。每项标注涉及文件，完成即勾。

## P0 · 观感硬伤（正确性）——已完成 ✅

实施记录：道路 44 条（pedestrian/footway 用石板色 + 细墨边，steps 带踏步纹）；
屋顶按矩形度分流（>0.85 用棱柱，hipped 真四坡；其余沿真实 ring 做低坡 hip fan，
顶点取环内最深点）；建筑/水体 clipPoly 裁剪；立面改为逐边 quad + 每面开间对齐
（uv.x = bay 数，墙角不再切窗）；船在合成海之后生成、只落在水内且靠建筑一侧
（0 → 14 条）；波纹 inPoly 校验；内联 JSON 转义 `<`。另修两个实施中发现的 bug：
手写墙几何须先把 ring 归一为 CCW（否则 FrontSide 剔掉外表面，只剩描边壳）；
prep 新增 `--place` 覆盖（--lat/--lon 抓取的数据无地名时页面标题不再回退到 style 名）。

- [x] **道路渲染**（最大缺口）。fetch 已下载 highway（Portofino 74 条，以
  pedestrian/footway/steps 为主），prep 却输出 `roads: []`。
  - prep：提取 highway 线，按 class 定宽（pedestrian 6m / residential 5m /
    footway 2.5m / steps 2m），裁剪到 plot，输出 `roads[{pts,w,kind}]`。
  - viewer：平铺 ribbon（三角带）+ 细墨边；steps 画横向踏步纹；pedestrian 用
    pavement 色而非沥青色——步行小镇的路就是石板广场的延伸。
  - 文件：`scripts/prep.mjs`、`viewer/entry.mjs`、`styles/*.json`（palette.road/pavement 已有）。
- [x] **屋顶贴合 footprint**。不再用 OBB 一盖了之：
  - 矩形度高的 footprint（area/OBB area > 0.85）保留现有棱柱；
  - 其余沿真实 ring 做「坡屋顶挤出」：ring 向内 offset 出脊线（简化：直骨架
    straight skeleton，或先做 hipped 四坡锥台），杜绝悬挑大板。
  - 真正实现 `roof.type: 'hipped'`（现在写 hipped 画的仍是 gabled）。
  - 文件：`viewer/entry.mjs`（或几何移到 prep，viewer 只画）。
- [x] **裁剪到 plot**。建筑 ring 与天然水体用现成 `clipPoly` 裁剪；边缘建筑不再
  悬出纸面。文件：`scripts/prep.mjs`。
- [x] **立面降噪**。
  - u 坐标改为面局部（用对象空间位置 + 面起点），窗格按开间对齐、墙角不被切断；
  - bayW 3.0 → 3.6–4.2（按 building id 播种微扰），墨框减细一个像素档；
  - 顶层窗高度收进檐口内；shopfront 只给临街面（有 road 邻近判定后）或
    `building:levels` 低且 type 为 commercial/retail 的建筑。
  - 文件：`viewer/entry.mjs` FACADE_FS、`scripts/build.mjs`。
- [x] **波纹与船落位**。波纹逐点 `inPoly` 校验；船沿「靠建筑一侧」的岸线法线
  偏移（用建筑密度判定海侧），且遍历全部水体而非 `water[0]`。
  - 文件：`scripts/prep.mjs`、`viewer/entry.mjs`。
- [x] **内联 JSON 转义**。`JSON.stringify(data).replace(/</g,'\\u003c')`，防 OSM
  名称含 `</script>` 打穿页面。文件：`scripts/publish.mjs`。

## P1 · 工作流与体验 ——已完成 ✅

实施记录：check.mjs（CHROME_PATH 可配）；inkcity.mjs 一条命令 + `npm run demo`；
页面工具栏 ⤓ PNG / ↻ spin / Aa labels，相机写 URL hash（已验证 #p=…&z=… 加载）；
街名沿最长路段中点布 serif 斜体 sprite（同名去重），地标红点 + 名称（prep 提取
place_of_worship/castle/lighthouse/historic/attraction）；新增 kyoto/paris/amsterdam/
santorini/nyc 五个带 sources 的预设（flat 屋顶路径已用 santorini 冒烟验证）；
林地地面用 palette.wood，树冠色随 style.season（summer/autumn）；meta.rotation
声明已删（未实现的功能不留空头支票）。

- [x] `scripts/check.mjs`：headless Chrome 截图（SKILL 第 6 步承诺了但无脚本），
  输出 `work/check.png`，供 agent 对照照片调 style。
- [x] 一条命令跑全程：`scripts/inkcity.mjs --place "…" --size 230 --style ligurian`
  （串起四段 + check），`npm run demo` 复刻 Portofino。
- [x] 页面交互：导出 PNG 按钮（renderer.domElement.toDataURL，preserveDrawingBuffer
  或渲染一帧后同步取）；自动旋转开关；相机状态写 URL hash（可分享视角）。
- [x] 街名标注：沿 road 中点的 canvas-sprite 衬线小字（OSM name 已 fetch）；
  可开关。地标 POI（church/castle/lighthouse）小图标 + 名称。
- [x] 更多 researched style 预设：`kyoto`（町屋木色+瓦灰）、`paris`（石灰墙+锌灰
  mansard）、`amsterdam`（砖红+山墙）、`santorini`（白+蓝顶）、`nyc`。每个附照片
  依据，写进 style JSON 的 `sources` 字段。
- [x] 林地地面用深绿而非草绿（lawns.kind 已区分，viewer 没用）；树冠秋色改为
  style 可选季节（现在硬编码两种橙树混在绿树里）。
- [x] `meta.rotation`：要么实现 plot 旋转（fetch 的 reach 已按对角线留余量），
  要么删掉声明。

## P2 · 保真度升级 ——已完成 ✅

实施记录：terrain.mjs 抓 AWS Terrarium 高程瓦片（z14，pngjs 解码，双线性采样）→
prep/build 透传 grid → viewer 位移纸面 + 截面 skirt、建筑基座取 ring 平均高程、
道路细分 draping、林地网格贴地、树/标注落位；无高程时回退平地（inkcity 里
terrain 软失败）。地标三类体块：church 钟楼+尖顶、castle 雉堞+角楼、lighthouse
白塔红带（Portofino 提取范围内只有教堂，castle/tower 路径待其他地点验证）。
水面反射改用 Reflector 平面反射（ghost mirror 方案光学上不成立，已弃）：
70% 平水色 + 30% 镜像，保持插画感。dusk 模式：paletteDusk 换色 + 窗玻璃暖黄
自发光 + 暖阳光/冷环境光 + 页面纸色，按钮或 ?dusk=1。微动效：船起伏、波纹漂移、
三只海鸥绕场；?still=1 冻结时间（check.mjs 默认带上）保证截图确定性。

- [x] **地形**。Portofino 是陡坡小镇，现在全平。方案 A：OSM contour/DEM（如
  AWS terrain tiles）采样高程 → 位移 slab 顶面网格，建筑基座取各自地块高程；
  方案 B：无 DEM 时按 coastline 距离 + 林地位置做示意性抬升。先做 A 的降级版：
  仅林地山丘隆起。
- [x] **地标专属几何**。church（钟楼+中殿）、castle/tower（雉堞方塔）、
  lighthouse。按 OSM `building=cathedral|church|castle|tower` + name 匹配，
  参数化体块替代通用挤出。SKILL 已承诺为「下一步」。
- [x] **水面反射**。平面反射（Reflector 降采样 + 纸色雾化）或假反射（建筑镜像
  网格 + 半透明水色叠加），保持插画感而非写实。
- [x] **晨昏模式**。palette 双套（day/dusk）， dusk 时窗玻璃暖黄自发光、
  纸色转暖灰；页面切换按钮。
- [x] **微动效**（可关）：船轻微起伏、水面波纹漂移、旗帜/海鸥。保持静态导出
  时的确定性（截图用固定 t）。

## P3 · 工程化 ——已完成 ✅

实施记录：几何抽到 scripts/geo.mjs，9 个 node --test 用例（含合成 fixture 的
prep 端到端回归）；GitHub Actions CI（test + 离线管线 + 截图 artifact）；
性能：墙体合并为单几何 + 逐顶点颜色属性（立面 1 draw call + 1 墨壳），
屋顶/顶盖按色合并、道路/墨边/踏步/波纹合并、船 instanced —— Portofino
2008 → 127 draw calls（含反射 pass），与建筑数解耦；版本 0.3.0 + CHANGELOG；
页面文案 i18n（?lang=zh）。

- [x] 几何单元测试（centroid/obb/clipPoly/coastline 链合成海）：`node --test`，
  用 Portofino 数据做快照回归。
- [x] 性能预算：当前每建筑 1 ShaderMaterial + 描边壳 ≈ 400 draw calls（95 建筑）。
  上千建筑时按 wall 色合并材质或 instanced attributes；立目标 < 300 draw calls
  @ 500 建筑。
- [x] `npm run all` / CI（GitHub Actions：test + demo build + 截图 artifact）。
- [x] 版本与 changelog；页面 chrome 文案 i18n（en/zh）。

---

# v2 · 与参考实现的差距对比与新路线图（2026-11-28）

本轮先修了两个缺陷：① 港湾倒影不再反射标注/海鸥（overlay 层 layer 1，
反射相机 clone 后 disable）；② 黄昏不再全窗亮灯（逐窗 hash + 每栋种子，
约 42% 亮、色温微差，店铺另算）。

## 对比方法

取一个同题材的公开实现（tarball）下载到 /tmp 做**方法论级**研读
（其 SKILL.md + references/city-json.md + seasons-occasions.md + Portofino 示例
渲染器），不复制代码，保持独立实现。架构差异：对方是 **SVG 2D painter**
（接受画家排序），我们是 **WebGL 真深度缓冲**。对方的长处在材质笔触、立面词汇、
街道生活与季节叙事；我们的长处在深度正确、自由 orbit、地形、平面反射、性能。

## 差距表

| 维度 | 参考实现 | Ink City 现状 | 差距 |
|---|---|---|---|
| 立面词汇 | 13 种 facade + 规则引擎（type/use/name/famous/minLevels/nearStreet）+ 单栋 override | 单一窗格 shader + shopfront | 大 |
| 立面细节 | painted 式窄窗+ painted surrounds/quoins、百叶开/合比例、阳台（some/all）、glazing bars、cornices/trim | 无 | 大 |
| 店铺 | POI 驱动（地图有 named shop 才开）+ fascia 招牌文字 + 雨棚深度/条纹 | 临街启发式、无招牌 | 中 |
| 屋顶 | OSM roof:shape、ridge long/short/street、roofTex（kawara/pantile/slate/tiles/copper）、eaves、parapet+屋顶设备、pyramidal | gabled/hipped/fan，无纹理/女儿墙/烟囱 | 大 |
| 著名建筑 | 保持完整不裁切（famous/cut 规则） | plot 裁剪会切边 | 小 |
| 铺装 | slabs 错缝/ishidatami/tiles/grid 四种真实铺装 | 平 ribbon | 中 |
| 街道家具 | 路灯 auto、咖啡桌+遮阳伞（POI 前）、招牌 | 无 | 中 |
| 树 | 7 种树形 + 物种规则（樱/松/柏）+ mix/share + 照片补树 | icosahedron blob 两种 | 中 |
| 人/车 | 行人/自行车/车（含 taxi share）沿路移动、crowd 倍率、雨伞 | 无 | 大 |
| 季节/天气/节庆 | 四季 + wet/dry + 雪/冰 + petals/fluff 雨丝 + haze + night litShare + 节庆 decor，每条 note 带来源 | summer/autumn + dusk | 大 |
| 水 | 岸边加深 wash + 亮水线 + 建筑/树/船倒影碎成水平软带 + 明暗波纹漂移 + 冰面 | 平色 + 30% 平面反射 + 波纹 | 中 |
| 阴影 | castShadow 投影多边形（建筑/树投在地面） | 无 | 中（观感大）|
| 笔触 | ink wobble + grain filter、双色阶 mottling wash 填充 | 完美 CG 直线 + 平涂 | 中（观感大）|
| 相机 | 命名视图（iso/cinematic/street/bird），开场 cinematic | 单 iso orbit + hash | 中 |
| 图例/notes/credits | legend（icon+count+source+相机跳转）+ notes 对话框 + credits + 旗徽 | status 一行 | 中 |
| 地标 | 每地手搭（图纸+照片，landmarks.js） | 参数化三类体块 | 大（逐地工作）|
| 船 | 码头成排系泊 + 锚地 + 小码头几何 | 沿岸散点 | 小 |

## P4 · 立面与屋顶词汇（用户问题 3，先做）

- [x] facade 类型系统 + 规则引擎（第一档）：build 支持 `styles.rules`
  （if type/name/minLevels/nearStreet → set facade/wall/shutters/levels…，
  首条命中）；viewer 实现 painted/house/brick（砌缝阴影）/plain（教堂光面）
  /office（窗带+竖框）五种 shader 分支；ligurian 示范规则：教堂→plain、
  ≥6层→brick（Portofino 无映射≥6层，brick 留给大城市 style 用）。
  - [ ] 余：timber/shophouse/warehouse/stucco 独立分支、单栋 overrides、
    雨棚条纹/深度参数。
- [x] painted（Ligurian）细节：窄窗、painted surrounds + quoins（转角石）、
  百叶开/合比例（shutterOpen）、louvred 百叶纹。
- [x] 阳台（some/all）：窗下栏杆带；cornices/trim：层线带 + 檐口线；
  glazing bars 窗棂。
- [x] 店铺改 POI 驱动（named shop 才开，Portofino 23 家）+ fascia 招牌文字
  （canvas texture，OSM name，贴临街面、随墙基高程）。
  - [ ] 余：雨棚条纹/深度参数。
- [x] 屋顶：读 OSM `roof:shape`（mansard→hipped 45°、pyramidal 等）；
  ridge long/short/street（street=平行最近道路）；eaves 参数；平屋顶 parapet +
  屋顶设备（水箱/空调块）；坡屋顶烟囱。
- [x] roofTex 程序纹理：kawara 垄 / pantile 波 / slate 带 / tiles 格 / copper 缝
  （按瓦色暖冷自动选 pantile/slate，style.roof.tex 可覆盖）。
- [x] 著名建筑不裁切（已被用户反馈推翻 → 改为“全部裁到墙”）：实测出界建筑悬空
  + 贴边墙面与剖面膜共面闪烁；现在所有建筑（含著名）统一裁到纸边内 0.35 m，
  著名建筑仅放宽入选门槛（≥15% 相交仍保留，但同样被墙裁切）。
  - [ ] 若日后真要“完整地标”：应改为加宽 plot 重捕而非越纸悬空。
- [x] 笔触与 wash：ink shell/边线逐顶点确定性 jitter（wobble ≈0.06m）；
  toon/facade 填充加双尺度 value-noise mottling + grain（±3% 亮度）。

## P5 · 地面与街道生活

- [x] 投影 castShadow：建筑/树/船沿太阳方向投在地面的扁平静影多边形
  （合并 decal，半透明深色 16%；MultiplyBlending 在透明 canvas 下表现异常，弃），
  grounding 观感关键。
- [x] 铺装四式：slabs 错缝 / ishidatami / tiles / grid，用于步行区与广场
  （walk ribbon shader，world-xz 错缝接缝；Portofino piazzetta 用 slabs 0.7m）。
- [x] 路灯 instanced 沿路 auto（18m 间隔交替两侧，dusk 灯头暖黄）；
  咖啡桌 + 遮阳伞 + 椅在 cafe/bar/restaurant POI 前（instanced，伞色 per-instance）。
  验证：debug 集中摆放截图确认；真实落点贴街面窄隙，多视角被建筑/树遮挡属正常。
- [x] 行人/自行车/车：instanced 沿 road polyline 移动（速度按种类，右侧通行
  偏移，行人走动微浮；数量按路长密度：Portofino 4 车/56 人/9 车自行车，
  车少符合限行村事实）；?still=1 冻结。
  - [ ] 余：taxi share、crowd 倍率、wet 时雨伞。
- [x] 系船柱（prep 沿成船码头边每 ~4.5m 产出，instanced）。
  - [ ] 余：man_made=pier 独立栈桥几何（需 fetch 扩展）；船改垂直系泊成排。

## P6 · 氛围：季节、天气、水、相机、图例

- [x] 四季（叶色 + 冬雪）：style.seasons 配置；树冠四套叶色（春含花信粉、
  秋橙、冬霜绿）；winter 时纸面/草地/林地/屋顶/路面按系数泛白（统一
  applyLook：dusk×winter 组合）；工具栏季节循环键 + `?season=` URL 参数。
  - [x] 天气（部分）：rain（斜雨丝跟随视域 + 半数行人撑彩伞，`?wx=rain`）。
    余：snow/petals/fluff、haze、冰面、雨伞颜色入 style。
- [x] 树形变体 + 物种规则（Gion 完成：枫/松/楠/樱/柏 + 默认共 6 种形态与季相；species
  优先取 OSM，缺失时按 `style.trees` 混合；Portofino 的伞松/柏柱尚未写进 ligurian）。
  余：照片补树 extra。
- [x] 水升级：岸边浅→深处加深的 wash（顶点色网格，2m 格距距岸距离场）；
  平面反射碎成水平软带（sin 调制 mix 强度）。（亮水线条带试过，在防波堤
  参差轮廓上锯齿，舍弃）。
  - [ ] 余：冰面（ice）、明暗双波纹。
- [ ] 夜/节庆：occasion decor（灯笼/串灯）+ crowd；每条 season/occasion
  note 必须带 source/url（schema 强制）。
- [x] 命名相机视图的前置：URL hash 支持 target（`&t=x,z`），writeHash 同步。
- [x] 命名相机视图：style.views（t/zoom/dir）+ 工具栏循环键 + `?view=id`；
  900ms 缓动过渡；Portofino 三视角 Harbour / From the sea / Quay street；
  控制台相机读数：hash 已含 p/z/t。
- [x] legend/notes/credits 面板：页脚 “notes & sources” →对话框（实测 vs
  示意说明、带链接的 credits），`?about=1` 直达；style.notes/credits 配置。
  - [ ] 余：季节/节庆 note 强制 source（schema）；旗徽；图例计数 chips。

## P7 · 逐地地标手搭与研究工作流

- [ ] landmarks 模块：每地一个 JSON/JS override（参数化部件组合，依据图纸/
  照片），build 加载；参数化三类体块保留为 fallback。
- [ ] SKILL 研究清单：屋顶脊向/形状照片、著名广场真实铺装、底层用途、
  行车侧、节庆日历；交付 notes 带来源。
- [ ] 画廊页：多地点 demo 静态索引（保持单文件原则）。

## v2.1 · Gion 京都实战检验（v0.12.0）

一条命令跑通 `inkcity.mjs --place "Gion · Yasaka Pagoda, Kyoto" --size 200 --style kyoto
--work work/gion`：212 栋、五重塔 + 佛堂、石畳坡道、高差 20 m，188 draw call（对照
花見小路 地块 273 栋 95 call，都在预算内）。先暴露，再修：

- **地名质心陷阱**：Nominatim 把「Gion, Kyoto」丢进圆山公园（57 栋，其余全是树）。
  prep 现对 <15 栋图幅报警并列出抓到的路名；SKILL 第 1 步要求先核对落在哪里。
- **fetch 只抓 node 的 POI**：京都的寺社与茶铺多数是 way（八坂の塔、太子堂、薬師堂、
  % Arabica 都在 way 上），node-only 查询一个都抓不到。已补
  `way[amenity|shop|tourism|historic]` + `node[tourism|historic]`。
- **kyoto 预设是 P4–P6 之前写的**：缺 rules / facade / roof.tex / seasons / views /
  notes。依京都市『京町家のいろは』、平入り・厨子二階・いぶし銀瓦重写（sources 见
  `styles/kyoto.json`）。
- **立面词汇缺日本**：新增 `machiya` shader（千本格子 / 虫籠窓 / 塗屋 / のれん），
  rules 分流：≥4 层→office、3 层→plain、寺社→plain。
- **地标体块缺日本**：新增 pagoda / hall / shrine 三类参数化体块；prep 带 religion，
  build 认 `building=pagoda|temple|shrine`。八坂の塔 `height=46` 与 `levels=5` 冲突
  （文献 36.4–46 m 都有出处）→ build 报警并信 height，viewer 以「层高不超过面宽」
  收到约 34 m。
- **路面一刀切**：二寧坂/花見小路 是 paving_stones/sett，大马路是 asphalt。prep 把
  `surface` 带成 `pave`，viewer 分三组路带（motor / 石畳 / asphalt）。
- **树没有物种观感**：京都 OSM 的树没有 species，新增 `style.trees` 混合 + 6 种
  形态/季相（枫红、松与楠常绿、樱粉、柏柱状）。
- 其他修补：CJK 衬线字体（label 与看板）、同院落 landmark label 去重、
  `roof.chimneys` 开关（町家无烟囟）+ 棟瓦、`view0` 开场视角、
  `check.mjs --params`、`inkcity.mjs --work DIR`、height vs levels 报警。

留下的口子：

- P7「逐地地标手搭」仍未做（现在是参数化体块 + style rule 可对单栋 set.height）；
  鸟居、三门、廊桥之类没有；整排町家同高同形来自 OSM 把一栋拆成多间。
- paris / amsterdam / santorini / nyc 预设仍是旧 schema（无 rules/seasons/views），
  kyoto 可当补写的模板。

## 保持的优势（不回退）

真深度缓冲（无画家排序伪影）、地形 draping、平面反射、合并几何性能预算、
单文件离线、MIT 独立实现、?still=1 确定性导出。

## 非目标（保持项目边界）

- 不做写实渲染、不做全球城市连续浏览、不做编辑器 UI——单文件单地块的插画
  diorama 是本项目的形状。
- 不引入运行时网络依赖（页面必须离线可开）；数据只在 fetch 阶段联网。
