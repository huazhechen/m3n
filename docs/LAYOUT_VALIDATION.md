# 布局与墨迹验收

当前纵向规则见[共享纵向间距求解](VERTICAL_SPACING.md)：两种谱式分别使用简谱M=24px的0.75倍下限，以及五线谱S=7.5px的2倍下限；舒适与最大间距由各自共享配置确定；已删除谱源行距指令。行内几何固定；每档选定断行后搜索保持页数的最大统一行距。
生产布局按真实字形和线条几何测量、分行及避让；独立浏览器审计读取最终 SVG，验证墨迹重叠、画布边界及 A4 容量。自动选宽规则见[宽度搜索](WIDTH_SEARCH.md)。

## 共用尺度

标题32px、副标题16px、歌词14px、署名及注释14.4px，普通字重500。简谱音乐字号M=24px，小节线高度1.25M=30px；五线谱谱间S=7.5px，音乐字号4S=30px。简谱Segno与Coda高度为M的0.75倍，即18px；五线谱为2S，即15px。谱内文字采用[五线谱独立字号层级](STAFF_NOTATION.md)，谱头及歌词继续共用字号。两种谱式房子数字到横线下缘的内部净空至少为M/24=1px。音乐内部几何按具体字号比例测量；行间与谱头采用[共享纵向规则](VERTICAL_SPACING.md)。

各谱式按自身音乐结构计算硬占宽，歌词按实际墨迹取约束。歌词块之间的最小净空随音乐横向三档取0／2／4px，不在块两侧附加外边距。歌词约束与音乐约束取较大值，剩余宽度在抵扣已有撑开量后按节奏权重伸展，不另设歌词舒适余量，见[歌词间距](LYRIC_SPACING.md)。

## 独立墨迹检查

`tools/lib/native-ink-collisions.mjs` 收集绘制图元并按复合符号归属形成对象。所有独立对象对都经过几何候选筛选，再以2倍分辨率的实际填充及描边确认重叠；未知角色及未标记图元也参加检查。对象类别不决定是否配对，曲线包围盒内部空白、虚线空隙及不可见元素不算墨迹。

复合符号内的部件属于同一对象。绘制端以 `data-m3n-join` 声明有意连接的图元，同一谱行内共享连接身份只豁免这两个图元的连接，不豁免同一音符的其他部件。五线是结构参考线；小节号白底是覆盖层，按各自显示约定处理。不同谱行的整体墨迹独立比较，不跨行复用连接豁免。五线谱适配器只负责现行对象分类。

检测器的类别矩阵及几何测试验证相交反例和分离正例。像素检查验证几何安全；乐谱音高、节奏、歌词、导航和连接语义由领域及谱源回归验证。

## 检查命令

所有重型检查串行执行，单测试worker、受限Node堆与聚合内存监控。`npm run check`、`npm run check:ci` 和 `npm run test:e2e` 自带内存守卫；其他重检查使用 `python3 tools/run-low-memory.py <命令>`。工作区上限2GB，默认1700MiB停止。

- `npm run check`：包边界、lint、类型、离线测试、生成物、合成功能谱的双谱式密度、谱集浏览器及核心页面端到端检查。
- `npm run check:ci`：与GitHub工作流相同的生成物、墨迹检测器和合成密度门禁。
- `npm run test:tools`：自动发现离线工具测试。
- `npm run test:notation-density`：五类合成功能谱例，验证真实字体、物理尺寸、连续高度、行数、事件完整性、显式换行及实际墨迹。两种谱式均执行，不读取产品曲库或固定具体作品的内容。
- `npm run test:scorebook:browser`：合成谱例的网页／谱集排版、打包及矢量PDF回归。
- `npm run test:pdf-font`：三类共享中文TTF和音乐字体的子集轮廓完整性。
- `npm run check:score-artifacts`：谱源、字体、度量及排版输入摘要的一致性。

验证编排由 `tools/verify-project.mjs` 管理，阶段耗时写入 `.tmp/verification-<mode>.json`；入口和预算见[验证编排](VALIDATION_REFACTOR.md)。谱例及覆盖见 [tools/fixtures](../tools/fixtures/README.md)。

## 手动曲谱诊断

产品曲库的视觉检查与功能测试分开。需要检查具体曲目时执行以下工具，并保留失败状态，不通过重试、删掉曲目或放宽容差隐藏问题：

- `node tools/compare-notation-density.mjs --scores=<slug> --widths=640`：指定曲目同宽双谱式检查。`--all` 检查全部曲库、独立作品和首页谱例；`--screenshots`、`--pdfs` 保存绘制结果，`--profile` 输出逐行诊断。
- `node tools/compare-optimal-notation-pages.mjs`：两种谱式分别执行完整选宽，再检查赢家页数和墨迹。
- `node tools/verify-numbered-font-design.mjs`、`node tools/verify-staff-font-design.mjs`：跨浏览器字体设计度量与实际阅读器一致性审计。
- `node tools/review-numbered-widths.mjs`：比较生产选宽、完整枚举及同页更大字体候选，并审计选中与替代方案。`--score=<片段>` 筛选；`--resume` 只接受相同代码、字体、谱源和基线。

`--metrics-only` 只适合测量，不作为墨迹验收。报告和图像写入忽略的 `.tmp/`；CI保存密度报告及失败日志。Chromium、PDF及浏览器测试共用 `tools/lib/chromium-options.mjs`，默认使用Playwright配套浏览器，可通过 `CHROMIUM_PATH` 指定版本。
