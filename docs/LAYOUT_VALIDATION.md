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

## 最优选宽下的末行留白统计

运行 `M3N_MEMORY_LIMIT_MB=1800 python3 tools/run-low-memory.py node --import tsx tools/audit-ending-widths.mjs --output=.tmp/ending-widths/before.json`，统计全部曲库、独立作品和首页谱例的简谱整曲末行。工具重建包，使用归档字体的精确几何及生产分页选宽流程（540～720px、5px步长、全部三个断行档位），不启动浏览器。

修改后用相同命令生成 `after.json`，并加 `--compare=.tmp/ending-widths/before.json`。比较要求谱源摘要、字体字节及曲目范围完全相同；同时有其他谱源修改时，在固定输入的独立工作区执行。报告记录各曲最优宽度、页数、行数及末行占宽，留白比例大于 `1e-6` 计为未撑满，另列留白超过20%的数量。真实曲目只作为排版审阅数据，不写入功能测试断言。结果保存在 `.tmp/`，不提交生成报告。

本次固定输入审阅（130首，基线 `9eb8d3d0`）：未撑满末行由3首降为0首，留白超过20%同样由3首降为0首；130首最优宽度全部不变，在各曲原最优宽度重算也为0首。K.545保持605px、2页、27行，末行由约70.30%改为撑满。此统计是归档字体下的简谱分页结果，浏览器字体及其他谱式需分别验收。

## 固定留白成本校准

包构建后运行 `M3N_MEMORY_LIMIT_MB=1800 python3 tools/run-low-memory.py node --import tsx tools/audit-ending-cost.mjs --output=.tmp/ending-widths/calibration.json`。合成扫描覆盖两种间距尺度、2/4/8/16/32行、三种前行平均间距及八种末行拉伸程度，共240个组合；另外用真实归档字体检查单音、双音短尾在两种谱式、三种宽度及两种分页模式下的实际收尾。

校准偏好是默认撑满：满行间距不超过舒适上限1.5倍的90个组合应撑满；达到上限8倍及以上的60个极端组合应留白；中间90个组合用于观察选择边界，不预设审美答案。这里的倍数仅是验证样本标签，不是生产决策门限。满足前两项的固定成本范围约为 `[0.273, 2.530)`；0.1使16个轻中度组合留白，1使这90个组合全部撑满，同时60个极端组合全部留白。因此采用固定成本1，以偏向对齐；它是明确偏好下的保守校准值，不声称存在唯一审美最优值。
