# 布局验收

功能回归使用合成谱例，实际曲目的视觉审阅单独执行。两种谱式均按最终绘制笔画检查裁切、越界及碰撞，验收不能替代或放宽生产排版中的避让。

## 自动检查

- `npm run test:notation-density`：五类合成谱例的双谱式密度、物理尺寸、事件完整性、显式换行及最终墨迹。
- `npm run test:scorebook:browser`：网页、谱集合页及矢量 PDF 一致性。
- `npm run test:pdf-font`：共享字体的 PDF 子集轮廓完整性。
- `npm run check:score-artifacts`：谱源、字体和排版输入摘要一致性。

## 手动审阅

`node tools/compare-notation-density.mjs --scores=<slug> --widths=640` 检查指定曲目的双谱式实绘；`--all` 检查全部曲库、作品与首页谱例。可加 `--screenshots`、`--pdfs` 保存谱面。只测量尺寸不能作为墨迹验收。

`node tools/compare-optimal-notation-pages.mjs` 检查两种谱式各自选宽后的页数与墨迹。跨浏览器字体检查使用 `tools/verify-numbered-font-design.mjs` 和 `tools/verify-staff-font-design.mjs`，覆盖 Chromium 与 WebKit。

性能诊断统一使用 `tools/benchmark-numbered-spacing.mjs`，五线谱加 `--staff`。默认使用生产选宽与安全剪枝；`--no-prune` 完整测量所有候选，用于穷举对照。报告与图像输出到 `.tmp/`，不提交 Git。

所有浏览器与生成检查串行执行，使用单 worker、受限 Node 堆及聚合内存守护，见[验证](VALIDATION.md)。浏览器默认使用 Playwright 配套版本，`CHROMIUM_PATH` 可指定 Chromium。
