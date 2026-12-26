# M3N · 乐谱与练琴

M3N 是网页应用，用于浏览曲库、查看简谱与五线谱、实时播放和练琴，支持动态排版、单曲 PNG 导出、音阶图与节拍器。首页直接进入曲库。

应用还提供本地写谱与草稿，以及包含完整语法参考的记谱指南。底层文本记谱格式名为 M3N（Max's Markup Music Notation），文件扩展名为 `.m3n`。

## 许可

谱间（M3N）的原创代码和配套技术文档采用 [MIT 许可证](LICENSE)。欢迎直接复用乐谱排版、播放和练琴工具等代码，包括用于商业或闭源项目。分发软件副本或其实质部分时，请一并保留版权声明和 MIT 许可全文。

- 曲谱、词曲、编曲及其导出文件不在上述授权范围内。使用这些内容时，请单独确认相关权利。
- 第三方代码、字体、音乐符号和音源等沿用各自的许可证。仓库收录的授权和来源说明见 [public/licenses/](public/licenses/)，其他依赖请查阅各自的许可文件。
- 上述许可不授予“谱间”的品牌名称和标识使用权。

## 仓库结构

| 目录 | 内容 |
| --- | --- |
| `packages/notation` | `@m3n/notation`：无平台依赖的语法、领域模型、诊断、格式化、分析及演奏编译。 |
| `packages/score-core` | `@m3n/score-core`，共用曲库浏览、本地作品与草稿、排版编排及播放会话。 |
| `packages/score-renderer` | `@m3n/score-renderer`：简谱页面、播放、导出与资源调度；自研 MIDI 和时间映射。 |
| `packages/numbered-notation` | 消费`ScoreDocument`的自研简谱测量、排版、分页及交互SVG绘制。 |
| `src` | React Web 应用、路由、曲库装载及浏览器适配。 |
| `worker` | Cloudflare Worker 部署入口，不依赖 Web UI。 |
| `docs` | 应用内用户文档与开发内部文档，见[文档索引](docs/README.md)。 |
| `tools` | 构建与辅助脚本。 |
| `tests` | 端到端测试（Playwright）。 |

应用通过 `score-core` 复用平台无关逻辑，存储、字体度量、绘制与音频由适配器提供。`score-core` 依赖 `notation` 领域模型与 `numbered-notation/layout` 共用布局入口。两种谱式共用选宽、断行和分页算法，直接消费 `ScoreDocument`。详细约定见[架构](docs/ARCHITECTURE.md)。

## 开发

```sh
npm install
npm run dev      # 启动本地开发服务器
npm run check    # lint、类型检查、单元测试、构建与端到端测试
npm run deploy   # 构建并部署到 Cloudflare
```

阅读器自动选宽，单曲 PNG 导出沿用当前阅读设置并保存为连续长图。播放支持进度定位、速度调整、移调与节拍器。乐谱共用 Barlow 西文字体、Bravura 音乐字体，以及曲库／独立作品／文档谱例三类中文 TTF；中文编辑预览采用系统字体。网页编辑器提供语法高亮、补全、可定位诊断和后台分析；手机可切换源码／预览，桌面可调整分栏。

当前工作区由 Code Shell 托管于 `/score/`，构建时使用 `VITE_BASE_URL=/score/ npm run build`；默认构建会覆盖托管目录并生成错误的资源路径。详见[托管说明](docs/HOSTING.md)。

`npm run check` 共用一次包构建，并发运行单元测试、浏览器测试和其他独立检查，完整检查必须在60秒内通过。`npm run check:non-e2e` 的独立预算为120秒；`npm run test:e2e` 的性能目标为60秒。覆盖与耗时说明见[门禁与测试去重](docs/VALIDATION.md)。

常用脚本：`npm run build`、`npm run test`、`npm run test:e2e`、`npm run lint`、`npm run typecheck:packages`、`npm run check:boundaries`。

### 本地乐谱与发布

- “保存并预览”把作品保存在此浏览器，编辑已有本地作品时更新原 ID，作品不自动过期。存储失败会保留输入并显示错误。
- 编辑器自动恢复和保存草稿，作品与草稿仅保存在当前设备。跨设备转移可下载并导入 M3N 文件。清除浏览器数据会删除本地作品和草稿。
- 内置曲库元数据由 Vite 插件在构建时生成，内置曲库正文通过共享资源包加载；独立作品按需加载谱源。新增 `.m3n` 后须运行 `npm run prepare:scores`，更新共享字体和资源摘要；提交钩子会校验并补齐生成物。
- `npm run test:e2e` 会构建隔离版本并临时启动 `127.0.0.1:4173` 的生产预览；不复用已有的同端口服务。测试不启动开发服务器。

## 文档

- 教程与完整语法参考统一收在 `docs/GUIDE.md`，从网页编辑器标题栏的“指南”进入；原手册地址继续跳转到对应章节。
- 项目维护见[架构](docs/ARCHITECTURE.md)、[验证](docs/VALIDATION.md)和[托管](docs/HOSTING.md)。
