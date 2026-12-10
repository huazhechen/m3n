# 阅读器排版审计

`tools/benchmark-numbered-spacing.mjs` 默认保留通用核心基线：540～720px、5px网格和默认三档。阅读器使用独立的540～640／540～720px、10px网格、两档及阅读模式评分；审阅阅读器时显式选择模式。

```sh
# 两谱式×宽松／紧凑，完整测量所有宽度，取得精确的次优版宽
node tools/benchmark-numbered-spacing.mjs --reader-matrix --no-prune --output=.tmp/reader-audit/report.json

# 单个模式的真实搜索性能：默认保留安全剪枝
node tools/benchmark-numbered-spacing.mjs --staff --reader-mode=compact --output=.tmp/staff-compact/report.json
```

`--reader-mode` 支持 `generic`、`comfortable`、`compact`；`--reader-matrix` 生成两谱式×两模式四组结果。阅读模式审计使用744×1133竖屏、DPR=2，每曲每模式独立文字测量缓存，浏览器字体准备仍复用。默认通用基线保留原有字体度量缓存策略。报告记录共享字体摘要、浏览器版本／视口、可获取的Fontconfig中文回退字体摘要、曲谱摘要和渲染器摘要；Fontconfig探测缺失不影响其他平台使用浏览器系统字体。

工具先重建包，再打包浏览器入口。多个审计可以使用隔离输出目录，但不得同时重建同一份包输出。与构建或全量检查并发时先安排好包构建的顺序。

## 成本解释

每个候选记录完整的音乐／歌词档位。`diagnostics` 提供胜出者、已测量的次优版宽、字号／拥挤／拉伸／均匀度／纵向／页尾／溢出／增页成本、各项差值及合计差值。均匀度同时提供各行横向单位节奏间距的均值、标准差和相对方差，便于区分真实差异改善与分母变化。

默认剪枝只证明胜出者，不证明跳过宽度中的次优者。只有 `alternativeIsExact=true` 时，报告中的次优版宽才是完整、无失败网格中的精确次优；需要比较很小的成本差时使用 `--no-prune`。同一版宽内部仍由生产选档器选择最佳规则，报告不声称列出了每个档位或所有可能断行。

`readingSummary` 按谱式／模式汇总页数，并对同一输入分别统计减页、增页、同页字号增大／缩小／相同。模式间比较和修改前后比较是两种不同口径，不能混为一谈。

基线比较需使用相同谱式和阅读模式。`--check` 在阅读模式下要求显式提供匹配的 `--baseline`，避免误套原通用基线。恢复执行同样检查阅读模式、字体、输入及渲染器身份。

功能验证使用合成谱例；实际曲目仅用于手工审阅和忽略目录中的审计报告，不固定进回归断言。

## 横向成本聚合对照

```sh
node tools/benchmark-numbered-spacing.mjs --reader-matrix --compare-aggregation --output=.tmp/aggregation/report.json
```

此审计不修改生产评分。它独立完成每个版宽的两个完整音乐／歌词档位，关闭按旧目标进行的宽度和档位剪枝，对同一份末行撑满几何分别使用按间隔平均与按行平均的拥挤／拉伸成本；均匀度、曲线、字号、页数、纵向及底部留白全部保持原规则。不能把最终缩短末行的几何混入此对照。两种谱式通过 `layoutInfo().lines` 提供分离的撑满／实绘间距副本，共用一个聚合对照函数。

报告的主结果仍是原按间隔目标，`aggregation.rowWinner` 是按行目标的胜出者，`originalWinnerRowCost` 是原胜出排版在按行目标下的成本，`rowObjectiveGain` 包含两者增页成本的差；`trials` 保留各宽度、档位及两种成本。按行目标变优仅表示该目标自身的收益，不证明视觉效果更好。审计耗时包含独立试档及诊断数据整理，不能直接当作阅读器选宽耗时。
