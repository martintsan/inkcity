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

## 非目标（保持项目边界）

- 不做写实渲染、不做全球城市连续浏览、不做编辑器 UI——单文件单地块的插画
  diorama 是本项目的形状。
- 不引入运行时网络依赖（页面必须离线可开）；数据只在 fetch 阶段联网。
