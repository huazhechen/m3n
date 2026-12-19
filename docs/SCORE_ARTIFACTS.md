# 乐谱生成物维护

修改谱源、装订配置、字体或排版依赖后，运行 `npm run prepare:scores`，并提交生成结果。生成过程离线执行。

## 环境与命令

首次准备 Python 环境：

```sh
python3 -m venv .tmp/font-subset-env
.tmp/font-subset-env/bin/pip install -r tools/requirements-fonts.txt
npm run prepare:scores
```

依赖版本由 `tools/requirements-fonts.txt` 锁定。生成器依次使用 `M3N_FONT_PYTHON`、已有的 `.tmp/font-subset-env/bin/python` 或系统 Python。网页与浏览器分页审计使用内置字体。需要对照系统字体的离线工具从 Fontconfig 读取系统字体，也可用 `M3N_SYSTEM_CJK_FONT` 指定已安装字体文件，字体集合用 `M3N_SYSTEM_CJK_FONT_INDEX` 指定字面索引（默认 0）。

生成器写入共享字体和摘要。生成完成后再校验或构建使用这些文件的产物。

## 提交的结果

`packages/numbered-notation/src/font-assets/` 保存以下共享字体和 `manifest.json`：

| 文件 | 用途 |
| --- | --- |
| `BarlowSemiCondensed-Medium.ttf` | 共用西文和数字。 |
| `Bravura.ttf` | 共用音乐字形。 |
| `NotoSansSC-Regular.woff2` | 曲库、独立作品和示例共用的中文子集，独立加载。 |

提交钩子使用仓库内的 `tools/fonts/NotoSansCJKsc-Regular.otf`（来源和许可见 `public/licenses/noto-sans/`）。生成器合并 `src/scores`、`src/works`、`src/examples` 下所有谱源、谱集标题和固定标签，排除西文及音乐字体已覆盖的字符。保留原始三次曲线，移除设备提示并展开 CFF 子程序。若内置谱源包含字体无法覆盖的字符，生成会报告缺字并停止。自编谱不参与子集生成。

增删谱源时完整暂存输入，提交钩子会重新计算字符集并暂存字体、清单和摘要。可用 `node tools/verify-font-design-outlines.mjs` 对照 FontTools 与网页解析器的全部字形边界和进宽。

字体清单记录生成器及输入字体的摘要，以及输出字符覆盖、长度和 SHA-256。西文及音乐字体同时保留同源 WOFF2，并生成 `display-font-data.ts`，供渲染库内嵌使用；归档 TTF 供设计度量和布局审计使用。生产构建校验内嵌字节与 WOFF2 一致。

`prepare:scores` 同时更新从分发 Bravura 提取的五线谱字形度量，以及 `config/score-artifacts.json` 中的谱源、排版依赖和字体摘要。新增、删除或修改乐谱会更新受影响结果；影响排版的代码或字体变化会刷新全部乐谱摘要。

同一命令还生成 `config/reader-layouts.json`。首调简谱、固定调简谱和五线谱分别对两种阅读字号完整搜索版宽，每个版宽都使用与浏览器相同的确定性断行和分页算法，只保存获胜版宽。生成器从分发字体读取设计度量，按谱源和排版依赖的摘要复用已有结果。网页构建将版宽清单压缩为按需加载的资源，浏览器以解析后的谱面内容匹配版宽，再按该版宽实时断行、分页和生成 SVG，复现提交前为该版宽选出的排版。改谱、移调、隐藏歌词或版宽清单失效时走实时全量选宽。

以上生成物均提交 Git。普通网页构建校验字体摘要并打包，无需 Python 或浏览器。资源格式和字体加载行为见[共享资源](LIBRARY_RESOURCES.md)。

## 提交与 CI

`npm run prepare` 安装 `.githooks`。提交前钩子运行乐谱生成器的 `--staged` 模式，刷新过期结果并加入提交；相关输入必须完整暂存，部分暂存会阻止提交。不要绕过失败的钩子。

`npm run check:score-artifacts` 只校验文件；CI 和生产构建拒绝过期结果。测试与浏览器验收入口统一见[验证](VALIDATION.md)。
