# 豆瓣电影增强助手 2.0（精简版）

> 在原作 **《豆瓣电影增强助手｜Douban Movie Enhancer》** 基础上做的**减法重构**：只保留四条真正每天会用的任务链，代码量降到原作约五分之一，首屏请求从约 96 次压到 25 次以内。

## 致敬原作

本项目**不是从零开始的发明**，而是站在 [@gawain](https://greasyfork.org/scripts/566223) 的作品上做精简。

- 原作：**豆瓣电影增强助手｜Douban Movie Enhancer v1.2.1**，作者 **gawain**，发布于 GreasyFork（[脚本 566223](https://greasyfork.org/scripts/566223)），许可 **Zlib/Libpng License**。
- 原作的聚合面非常广：Letterboxd / 烂番茄 / MTC / Bangumi / MAL 多站评分，PT / NZB / 网盘 / 字幕 / 论坛 / 在线观看多路聚合，还有 Top250 等一系列附加功能。没有它，就没有本项目的接口摸排、站点选择器与踩坑经验。
- 本仓库只做**删减与重排**：去掉冗余链路、去掉 jQuery 依赖、重写 UI 与请求层，其余功劳归原作者。若你要的是功能最全的版本，请优先使用原作。
- 本精简版沿用原作的 **Zlib/Libpng License**，见 [LICENSE](LICENSE)。

## 安装

1. 浏览器安装 [Tampermonkey](https://www.tampermonkey.net/)（Brave / Chrome / Edge / Firefox 均可）。
2. 点下面的链接安装：
   **[安装脚本](https://github.com/acesaint/douban-movie-enhancer-lite/raw/main/douban-movie-enhancer-lite.user.js)**
   （若浏览器直接显示源码，复制全部内容 → Tampermonkey → 添加新脚本 → 粘贴保存。）
3. 打开任意豆瓣影片页，例如 <https://movie.douban.com/subject/1292052/>。

脚本自带 `@downloadURL` / `@updateURL`，后续版本 Tampermonkey 会提示自动更新。

> 从 1.2.1 升级：**先停用旧脚本（别删，留作回滚）**，再装本脚本。旧配置会自动迁移，只继承 **MDBList API Key** 与 **Jellyfin 地址 / API Key**，其余一律不继承。

## 它做什么

只做四件事，全部在影片页完成：

| 模块 | 内容 | 触发时机 |
|---|---|---|
| 其他站点评分 | IMDb、烂番茄（影评人 / 观众）、MTC、Letterboxd | 页面加载即跑 |
| 媒体库 | Jellyfin 是否已入库、命中文件名、点击直达详情页；**豆瓣按季分条目时自动对齐整剧并直达该季** | 页面加载即跑 |
| 国外 PT | PTP / HDB / BLU / BHD / AVZ 等 12 站，命中数与直达链接 | 页面加载即跑 |
| 字幕 | SubHD / R3Sub / Zimuku / OpenSub 四站 | **默认折叠，点「检测字幕」才发请求** |

界面：标题正下方一条 **4 格评分带**（站点名 / 大号数字 / 票数），右栏最上方一张 **三段堆叠卡**（媒体库 / 国外 PT / 字幕），不遮挡豆瓣自身的「在哪看」。

## 配置

侧栏「⚙ 设置」或油猴菜单「DME2 设置」，四个页签：

| 页签 | 填什么 |
|---|---|
| 评分 | **MDBList API Key**（[免费申请](https://mdblist.com/preferences/)）；留空则退化为四路直连 |
| 媒体库 | Jellyfin **服务地址** + **API Key** + 启用；填完点「测试连接」 |
| PT | 12 站勾选（默认 5 站）、并发、超时 |
| 字幕 | 4 站勾选、自动检测开关、并发、超时 |

配置存在 Tampermonkey 存储里，可在设置底部**导出 / 导入** JSON。

### 状态标记

| 标记 | 含义 | 怎么办 |
|---|---|---|
| 绿色（已入库 / 数字） | 命中，可点击直达 | — |
| 琥珀「需登录」 | 站点要求登录 | 点 chip 去站点登录 |
| 琥珀「Key 无效」 | Jellyfin 返回 401 | 到 Jellyfin 控制台 → API 密钥重新生成 |
| 琥珀「受限」 | 403 / 429 / 验证码 | 稍后重试或换网络 |
| 灰「未入库 / 无」 | 确实没找到 | 点 chip 用站点自带搜索 |

## 自检与观测

影片页控制台执行：

```js
__DME2__.perf()
// { totalMs, chainMs:{ratings,media,pt,subs}, requests, cacheHits, dedupHits, hosts, subsRunning }
```

- `hosts` 按域名累计请求数，是「有没有偷偷请求别的站」的直接证据。
- 想手动重跑字幕检测：`__DME2__.startSubs()`；打开设置：`__DME2__.openSettings()`。

## 与原作的对比

| 指标 | 原作 1.2.1 | 本精简版 2.0.0 |
|---|---|---|
| 行数 | 2,297 | **563**（24.5%） |
| 体积 | 122,617 字节 | **53,917 字节**（44.0%） |
| 外部依赖 | jQuery + 2 个 `@require` + `@resource` | **零依赖**，原生 DOM |
| 单页请求上界 | 约 96 次 | **≤ 25 次**（未命中时另加 1 次容量探测 + 1 次全库扫描，7 天缓存） |
| 站点 | Bangumi / MAL / OMDb / Emby / Plex / Top250… | 全部移除，只留四链 |

## 已知限制

- **Jellyfin 鉴权**：部分服务端（实测 `Jellyfin-NAS 12.4.0`）只接受标准 `Authorization: MediaBrowser Client/Device/DeviceId/Version/Token` 头，`?api_key=` 与 `X-Emby-Token` 一律 401。脚本三头同发，兼容标准 Jellyfin 与此类反代。
- **`AnyProviderIdEquals` 可能被忽略**：同一台服务器上，不同 IMDb 会返回全库（255 条）。因此查询顺序为 英文名 → IMDb → 中文名/又名（≤3 次），命中一律靠客户端 `ProviderIds.Imdb` 精确匹配，**绝不「返回了条目就当已入库」**。
- 库内是纯中文名、豆瓣只有外文名时，可能判「未入库」并给搜索直达链接 —— 这是预期的保守行为。
- **豆瓣按季分条目 vs 媒体库整剧一条目**：2.0.1 起已对齐。豆瓣「纽约重案组 第十二季」会匹配库内整剧 `NYPD Blue`，chip 显示「已入库（第12季）」并直接跳该季详情；找不到当季子项时降级显示「已入库（整剧）」。同名重启版按「剧集首播年 ≤ 本季年份 + 2」排除。
- **季页评分为「整剧」口径**：豆瓣按季分条目，而 IMDb / MTC 没有季级总分（RT 有但默认不取，避免四格口径不一致）。季页四格的副行会标「整剧」，Letterboxd 只收电影，剧集页显示灰色「剧集不收录」。
- 搜索匹配坚持「类型 + 标题」双证：烂番茄按 `/tv/` 与 `/m/` 区分，标题归一化后不全等就判「未获取」，**绝不取搜索结果第一条充数**。
- PT / 字幕站点的选择器会随站点改版失效，失效时 chip 显示「无」或「错误」，欢迎提 issue 并附页面结构。
- 无 Bangumi / MAL / 网盘 / 在线观看聚合 —— 需要这些请用原作。

## 更新记录

**2.0.2（2026-12-06）**

- **评分实体归一**：豆瓣季页的 IMDb 字段其实是「本季第 1 集」的 ID（例如 S07E01），拿它取分必然错位。现在季页先用一次 IMDb GraphQL 找到母剧（`title{series{series{…}}}`），IMDb 评分、Jellyfin 全库扫描、PT 与字幕的 `{imdb}` 全部改用母剧 ID；电影页零额外请求。
- **修 IMDb 全站失效**：`api.graphql.imdb.com` 现在强制要求 `x-imdb-client-name`，缺失直接被 CloudFront 403（这就是「IMDb 未获取」的真正原因）。
- **修烂番茄拿错片**：搜索页把电影排在剧集前面，且剧集行的属性名是无连字符的 `startyear` / `tomatometerscore`。旧逻辑年份匹配失败后会取第一条，结果显示了无关电影的分数。现在按类型筛行 + 标题全等判定，匹配不到就留空。
- **修 Letterboxd**：只收电影，剧集页不再发请求（显示「剧集不收录」）；JSON-LD 解析兼容 `/* ![CDATA[ */` 包装；`classify` 不再因正文出现 `cloudflare` 字样误判受限。
- 实测：NYPD Blue S7 → IMDb 7.8（整剧）／烂番茄 83%／MTC 83／Letterboxd 剧集不收录，共 3 次请求。

**2.0.1（2026-12-06）**

- 修复「库里明明有、插件却显示未入库」的季剧错位：豆瓣按季分条目、Jellyfin 整剧一条目，且两者 IMDb 不同。现在拆名会剥离 `第N季 / Season N / S12` 得到基础名，季页可命中整剧并深链到对应季。
- 新增兜底：主查询全空时，先探库容量，小库（≤3000 条）拉全量清单在客户端按 IMDb / 标题精确匹配；7 天缓存，大库跳过。
- 顺带修正中文季号换算（「十季」曾被算成 0）。

**2.0.0（2026-12-05）** 首个公网版本。

## 文档

- [设计方案与实施记录](docs/设计方案.md)
- [第 7 次自检报告（Jellyfin 401 根因取证）](docs/自检报告-第7次.md)
- [第 8 次自检报告（季剧对齐与兜底扫描）](docs/自检报告-第8次.md)
- [第 9 次自检报告（评分实体归一与 IMDb 403）](docs/自检报告-第9次.md)
- [真机验证清单](docs/真机验证清单.md)

## 许可

原作 **gawain** 声明为 **Zlib/Libpng License**；本项目作为其演绎作品，沿用同一许可，详见 [LICENSE](LICENSE)。

---

如果这个精简版帮你省了时间，请先去给[原作者点个好评](https://greasyfork.org/scripts/566223)——真正的繁重工作是他做的。
