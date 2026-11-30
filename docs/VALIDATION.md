# 验证

| 命令 | 范围 |
| --- | --- |
| `npm test` | 包与应用单元测试、离线工具及 PDF 字体检查。 |
| `npm run check:non-e2e` | 包边界、lint、离线测试、生成物、类型、浏览器及双谱式密度回归。 |
| `npm run test:e2e` | 隔离构建及核心页面端到端测试。 |
| `npm run check` | 串行执行上述两段完整检查。 |
| `npm run check:ci` | CI 生成物、检测器及合成密度门禁。 |

非 E2E 与 E2E 各有120秒预算。构建检查使用隔离输出目录，避免覆盖托管的 `dist/`。首次使用浏览器测试时运行 `npx playwright install chromium`；WebKit 场景另需安装对应浏览器及系统依赖。默认使用 Playwright 配套浏览器，可通过 `CHROMIUM_PATH` 指定已有 Chromium。

项目所有构建、生成、测试和浏览器进程合计必须低于3 GB。字体生成、完整测试、浏览器审计和验证构建等重检查串行执行，使用一个测试 worker 和有界 Node 堆；单独执行重检查时通过 `python3 tools/run-low-memory.py <命令>` 启动聚合内存守护。守护默认在2700 MiB时停止任务，`M3N_MEMORY_LIMIT_MB`可设为256～2800 MiB，为3 GB上限预留余量。托管构建和发布可与验证并行，通过 `python3 tools/run-low-memory.py --hosted-build <命令>` 启动；该模式仍检查所有任务的聚合内存。不要同时向同一输出目录发布两个构建。

完整单元测试复用一个 worker，Node 堆上限为768 MiB；其余验证任务默认512 MiB。堆上限不能替代聚合内存守护，工作区有更严格上限时通过 `M3N_MEMORY_LIMIT_MB` 降低停止阈值。

功能测试使用人工构造的最小谱例。曲库、分类与字体的一致性检查可读取发布文件；实际乐曲的视觉审阅与功能测试分开，不固定歌曲内容作为功能断言。最终谱面检查见[布局验收](LAYOUT_VALIDATION.md)。

共享布局保留穷举、随机、边界值与精确几何对照。验证不得以放宽碰撞阈值、忽略失败或重试掩盖问题。字体与生成物维护见[生成物](SCORE_ARTIFACTS.md)。

`npm run test:scorebook` 验证选宽、合页与评分；`npm run test:pdf-font` 按批检查三类中文 TTF 和已用 Bravura 字形的 PDF 子集，不启动浏览器。`npm run test:scorebook:browser` 使用合成谱例及独立的测试字体，验证真实度量、SVG 边界和 Canvas 输出；临时打包完成后才启动浏览器，测试字体不进入发布资源。

双谱式真实字体密度回归输出 `.tmp/notation-density/report.json` 和完整日志，CI 即使失败也上传 `notation-density-report` 附件。碰撞与越界报告包含输入、宽度、谱式和具体位置。浏览器上下文及字体缓存分批释放；浏览器崩溃与排版断言均保留失败状态。
