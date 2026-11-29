# M3N — Max's Markup Music Notation

M3N 是一种面向旋律制谱的文本记谱语言。本仓库实现浏览器端的 M3N 编辑器：在线编写、阅读、试听和导出乐谱，以简谱为主，也支持五线谱单曲显示与导出。首页集成 M3N 指南与手册。

## 仓库结构

| 目录 | 内容 |
| --- | --- |
| `packages/notation` | `@m3n/notation`：无平台依赖的语法、领域模型、诊断、格式化、分析及演奏编译。 |
| `packages/score-renderer` | `@m3n/score-renderer`：简谱页面、播放、导出与资源调度；自研 MIDI 和时间映射。 |
| `packages/numbered-notation` | 消费`ScoreDocument`的自研简谱测量、排版、分页及交互SVG绘制。 |
| `src` | React Web 应用、路由、曲库装载及分享服务。 |
| `worker` | Cloudflare Worker 部署入口，不依赖 Web UI。 |
| `docs` | 应用内用户文档与开发内部文档，见[文档索引](docs/README.md)。 |
| `tools` | 构建与辅助脚本。 |
| `tests` | 端到端测试（Playwright）。 |

包依赖方向保持 `src -> score-renderer -> notation` 和 `src -> numbered-notation -> notation / txml`；`notation` 不依赖 React、DOM 或渲染器。渲染与演奏直接消费 `ScoreDocument`。详细约定见[前端架构](docs/ARCHITECTURE.md)与[代码图谱](docs/CODEGRAPH.md)。

## 开发

```sh
npm install
npm run dev      # 启动本地开发服务器
npm run check    # lint、类型检查、单元测试、构建与端到端测试
npm run deploy   # 构建并部署到 Cloudflare
```

编辑器提供语法高亮、补全、可定位诊断和后台分析；手机可切换源码／预览，桌面可调整分栏。阅读器自动选宽，打印和导出沿用当前阅读设置。简谱可保存为连续 PNG 长图，或自动分页后通过浏览器打印、另存为矢量 PDF；预览跟随当前阅读分页设置。乐谱共用 Barlow 西文字体、Bravura 音乐字体，以及曲库／独立作品／首页谱例三类中文 TTF；中文编辑预览采用系统字体。播放支持进度定位、速度调整、移调与节拍器。

当前工作区由 Code Shell 托管于 `/score/`，构建时使用 `VITE_BASE_URL=/score/ VITE_SUBMIT_MODE=remote npm run build`；默认构建会覆盖托管目录并生成错误的资源路径。详见[托管说明](docs/HOSTING.md)。

验证分为两个独立的120秒硬预算：`npm run check:non-e2e` 和 `npm run test:e2e`。`npm run check` 串行执行两段，E2E复用本轮包构建，重新生成隔离网页，任一段超时都会失败。覆盖与耗时说明见[门禁与测试去重](docs/VALIDATION_REFACTOR.md)。

常用脚本：`npm run build`、`npm run test`、`npm run test:e2e`、`npm run lint`、`npm run typecheck:packages`、`npm run check:boundaries`。

### 本地乐谱与提交

- “保存并预览”把作品保存在此浏览器，编辑已有本地作品时更新原 ID，作品不自动过期。存储失败会保留输入并显示错误。
- 编辑器自动恢复和保存草稿；需要跨设备访问时，可使用临时分享链接。清除浏览器数据会删除本地作品和草稿。
- “临时分享”生成保留 15 天的链接。本地调试时默认模拟分享（写入 localStorage），需要请求真实接口时设置 `VITE_SUBMIT_MODE=remote`。
- 内置曲库元数据由 Vite 插件在构建时生成，内置曲库正文通过共享资源包加载；独立作品按需加载谱源。新增 `.m3n` 后须更新共享字体和资源摘要。
- `npm run test:e2e` 会构建本地模拟分享版本并临时启动 `127.0.0.1:4173` 的生产预览；已有该地址服务时复用。测试不启动开发服务器。

## 文档

- 指南与手册分别由 `docs/GUIDE.md`、`docs/MANUAL.md` 提供，在首页通过“浏览指南”“查阅手册”切换阅读。
- 开发内部文档包括 [ARCHITECTURE.md](docs/ARCHITECTURE.md)、[CODEGRAPH.md](docs/CODEGRAPH.md) 与 [NATIVE_ENGINES.md](docs/NATIVE_ENGINES.md)。
