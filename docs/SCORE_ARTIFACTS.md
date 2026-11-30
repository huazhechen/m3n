# 乐谱生成物维护

修改谱源、装订配置、字体或排版依赖后，运行 `npm run prepare:scores`，并提交生成结果。生成过程离线执行。

## 环境与命令

首次准备 Python 环境：

```sh
python3 -m venv .tmp/font-subset-env
.tmp/font-subset-env/bin/pip install -r tools/requirements-fonts.txt
npm run prepare:scores
```

依赖版本由 `tools/requirements-fonts.txt` 锁定。生成器依次使用 `M3N_FONT_PYTHON`、已有的 `.tmp/font-subset-env/bin/python` 或系统 Python。保留已安装的虚拟环境；中文字体使用仓库中的 `tools/fonts/NotoSansCJKsc-Regular.otf`，不下载字体，转换中间文件仅缓存在 `.tmp/`。

生成与检查须遵守[验证](VALIDATION.md)中的内存限制。

## 提交的结果

`packages/numbered-notation/src/font-assets/` 保存以下五份 TTF 和 `manifest.json`：

| 文件 | 用途 |
| --- | --- |
| `NotoSansSC-library.ttf` | 曲库、封面和目录。 |
| `NotoSansSC-works.ttf` | 独立作品。 |
| `NotoSansSC-examples.ttf` | 首页谱例。 |
| `BarlowSemiCondensed-Medium.ttf` | 共用西文和数字。 |
| `Bravura.ttf` | 共用音乐字形。 |

中文字体覆盖所属类别的谱源及固定谱头文字。清单记录谱源、装订配置、生成器及上游字体的输入摘要，以及输出字符覆盖、长度和 SHA-256。西文及音乐字体同时保留同源 WOFF2，并生成 `display-font-data.ts`，供渲染库内嵌使用；归档 TTF 供 PDF 排版与字体嵌入使用。生产构建校验内嵌字节与 WOFF2 一致。

`prepare:scores` 同时更新从分发 Bravura 提取的五线谱字形度量，以及 `config/score-artifacts.json` 中的谱源、排版依赖和字体摘要。新增、删除或修改乐谱会更新受影响结果；影响排版的代码或字体变化会刷新全部乐谱摘要。

以上生成物均提交 Git。曲库资源包与离线谱集工具直接复用归档 TTF。普通网页构建仅校验字体摘要并打包，无需 Python 或浏览器；资源格式和字体加载行为见[共享资源](LIBRARY_RESOURCES.md)，导出见[谱集](SCOREBOOK.md)。

## 提交与 CI

`npm run prepare` 安装 `.githooks`。提交前钩子运行 `node tools/score-artifacts.mjs --staged`，刷新过期结果并加入提交；相关输入必须完整暂存，部分暂存会阻止提交。不要绕过失败的钩子。

`npm run check:score-artifacts` 只校验、不修改文件；CI 和生产构建拒绝过期结果。测试与浏览器验收入口统一见[验证](VALIDATION.md)。
