# 微信小程序

小程序只提供曲库和乐谱浏览，两页分别为 `pages/library/index` 和阅读分包内的 `pages/reader/index`。没有“更多”菜单、节拍器、音阶图、播放或图片导出；这些功能仍可在网站使用。

## 构建与体验版

`npm run build:miniprogram` 将原生工程和共享乐谱代码打包到 `miniprogram/dist/`。构建后在微信开发者工具导入 `miniprogram/`，工程配置的 `miniprogramRoot: "dist/"` 会加载构建产物；也可单独导入 `miniprogram/dist/`，其中的工程配置使用 `miniprogramRoot: "./"`。不要将源码目录设为小程序根目录，源码不包含运行所需的共享模块。

工程已配置实际 AppID。小程序通过微信代码包提供曲库和谱源，不需要自有域名或云开发。曲库和 gzip 谱源包位于主包，谱源使用 `.br` 后缀保留字节，读取后用 gzip 解码。阅读分包包含共用排版代码、Canvas 适配和字体。构建检查每包不超过2 MiB、总大小不超过20 MiB；上传后仍须核对微信编译后的包大小。没有音源分包或音频 WASM。

构建完成后可以通过 `miniprogram-ci` 编译、预览和上传。上传产生开发版本，体验版设置及体验成员由具有权限的微信账号管理。微信 CI 编译成功只代表代码包可上传，不能代替真机启动验证；可用 `miniprogram-ci.getCompiledResult` 导出实际编译代码并运行本地视图测试。

## 曲库与阅读

曲库和谱源由网站的相同源码生成。曲库支持搜索、收藏、分类和首字母分组，复用共享搜索及排序算法，偏好保存在设备本地。曲目呈白色描边卡片，标题和元数据居中，右上角为收藏按钮。首次使用提示可关闭，关闭状态保存在设备本地。

分类和首字母模式在结果不少于12首时都显示右侧歌曲索引。索引按当前列表实际顺序取每首歌的标题拼音首字母，数量超过可用高度时均匀采样，保留首尾。点击跳到对应歌曲；上下拖动时持续定位，并显示当前字母。索引使用高度28px的普通视图，不继承原生按钮的宽度、行高或外边距。窗口变化、搜索、收藏和切换模式都会更新索引。分类模式保留分类内的曲目顺序。

阅读页可切换简谱与五线谱，按页浏览。它复用网站的完整布局求解，通过当前设备 Canvas 测量字体并绘制；谱面外也显示曲目标题。页眉左侧可返回曲库。两页共用 `miniprogram/pages/library/brand-icon.png`，该图也用于微信头像。

## 启动和兼容性

两页均先注册 Page，再在生命周期内加载依赖。曲库使用独立的 `shared/library.js`，不引入解析器或排版器。阅读页先加载轻量设置，随后在可捕获错误的范围内加载 `shared/score.js` 和阅读分包的 `rendering.js`。文件、模块、字体和画布初始化失败时保留页眉与重试入口。

微信 Page 实例自带 `renderer` 属性，值为 `webview` 或 `skyline`；不得将该属性用作乐谱排版模块缓存。阅读页使用独立的 `scoreRenderer` 字段，测试必须保留平台自带的 `renderer` 字段以捕获命名冲突。

`lazyCodeLoading: "requiredComponents"` 使组件和页面按需加载。导航和像素比读取兼容 `getWindowInfo`、`getSystemInfoSync`，二者失败时保留默认几何尺寸。缺少 `Intl.Collator` 时，共享排序按预生成的拼音键和数字段比较。构建时将 Unicode 属性正则展开为等价字符集，按需提供现代数组和字符串方法，不改变共享排版算法。

## 验证

构建后运行 `npm run typecheck:miniprogram` 和 `npm run test:miniprogram`，使用聚合内存守护执行且不得与其他重任务并行。测试使用短合成曲库，覆盖原生页面注册、平台保留属性、两种工程导入方式、搜索、收藏、采样索引的点击和拖动、错误重试，以及两种谱式的完整排版与绘制。

`view.test.mjs` 使用微信官方 WXML/WXSS 编译器和组件模拟器，并在 Chromium 中应用编译后的样式，按320px和390px宽度验证卡片、按钮文字居中、导航尺寸和索引不超出视口，同时用实际字体和 Canvas 绘制两种谱式。截图保存在 `.tmp/miniprogram-visual/`。

对微信 CI 导出代码可执行：

```sh
python3 tools/run-low-memory.py env M3N_MINIPROGRAM_TEST_ROOT=/path/to/compiled node --test --test-concurrency=1 miniprogram/view.test.mjs
```

以上是本地兼容和渲染验证，不能代替微信客户端与具体 Android、iOS 设备的最终验收。微信接口以[官方文档 MCP](https://developers.weixin.qq.com/doc/mcp)为准。
