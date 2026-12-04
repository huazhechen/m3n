# 微信小程序

小程序只提供曲库和乐谱浏览，两页分别为 `pages/library/index` 和阅读分包内的 `pages/reader/index`。没有“更多”菜单、节拍器、音阶图、播放或图片导出；这些功能仍可在网站使用。

## 构建与体验版

`npm run build:miniprogram` 将原生工程和共享乐谱代码打包到 `miniprogram/dist/`。构建后在微信开发者工具导入 `miniprogram/`，工程配置的 `miniprogramRoot: "dist/"` 会加载构建产物；也可单独导入 `miniprogram/dist/`，其中的工程配置使用 `miniprogramRoot: "./"`。不要将源码目录设为小程序根目录，源码不包含运行所需的共享模块。

工程已配置实际 AppID。正常曲库和读谱资源仍由微信代码包提供，不使用公网 CDN、GitHub、jsDelivr，也不需要云开发。用户授权的临时v6字体诊断页会直接从自有域名 `score.cheesefans.com` 加载两份字体，详见后文。曲库、字体和 gzip 谱源包位于主包，谱源使用 `.br` 后缀保留字节，读取后用 gzip 解码。阅读分包包含共用排版代码和 Canvas 适配，引用主包唯一的字体注册模块。构建检查每包不超过2 MiB、总大小不超过20 MiB；上传后仍须核对微信编译后的包大小。没有音源分包或音频 WASM。

构建完成后可以通过 `miniprogram-ci` 编译、预览和上传。上传产生开发版本，体验版设置及体验成员由具有权限的微信账号管理。微信 CI 编译成功只代表代码包可上传，不能代替真机启动验证；可用 `miniprogram-ci.getCompiledResult` 导出实际编译代码并运行本地视图测试。

## 曲库与阅读

曲库和谱源由网站的相同源码生成。曲库支持搜索、收藏、分类和首字母分组，复用共享搜索及排序算法，偏好保存在设备本地。曲目呈白色描边卡片，复用手机网页的最小高度80px与12px间距，元数据换行时自然增高；手机布局隐藏作者栏。标题和元数据居中，右上角保留44px收藏按钮点击区。首次使用提示可关闭，关闭状态保存在设备本地。

分类和首字母模式在结果不少于12首时都显示右侧索引。索引生成、容量计算、紧凑间距和拖动命中统一由 `@m3n/score-core/library` 提供，与网站共用；平台层仅负责测量视口和调用滚动接口。首字母模式每个分组只显示一个字母，不采样；每项最高18px，空间不足时同步缩小间距和文字，完整保留所有字母。分类模式按当前列表实际顺序取每首歌的标题拼音首字母，先以18px紧凑间距按可用高度计算容量，超出后才均匀采样，保留首尾。有收藏时，两种模式都在索引开头保留独立的 ★ 入口，定位到收藏分组。点击和上下拖动都按实际格高定位，并显示当前字母。字母序直接定位分组标题，标题顶边对齐固定栏下沿；末组至少占据一屏内容高度，使最后的分割线也能滚到可见区域顶端。索引点击和拖动均立即定位，不叠加点击动画。索引使用普通视图，不继承原生按钮主题。窗口变化、搜索、收藏和切换模式都会更新索引；高度计算扣除底部安全区，分类模式保留分类内的曲目顺序。

阅读页可切换简谱与五线谱，按页浏览。它复用网站的完整布局求解，通过当前设备 Canvas 测量字体并绘制；正常显示时曲目标题只保留在谱面中，加载和错误状态仍显示标题。页眉左侧显示品牌图标、「谱间」和8位构建提交 hash，点击品牌返回曲库。hash 在构建时从 Git 读取；有未提交修改时加 `+` 标识，发布包必须从已提交源码重新构建并核对 hash。两页共用 `miniprogram/pages/library/brand-icon.png`，该图也用于微信头像。

导航、谱式切换、翻页、收藏和重试使用带 `aria-role="button"` 的可点击 `view`，由自身 Flex 布局和独立文字节点控制居中；禁用状态同时提供 `aria-disabled` 和事件入口检查。普通浏览控件不使用原生 `button` 的主题，避免真机的默认宽度、边距影响布局。谱式与翻页控件固定为水平排列，收藏保留卡片右上角44px点击区。

## 启动和兼容性

两页均先注册 Page，再在生命周期内加载依赖。曲库使用独立的 `shared/library.js`，不引入解析器或排版器。阅读页先加载轻量设置，随后在可捕获错误的范围内加载 `shared/score.js` 和阅读分包的 `rendering.js`。文件、模块、字体和画布初始化失败时保留页眉、构建 hash 与重试入口。字体失败时额外显示可复制的诊断：构建 hash、微信与基础库版本、设备信息、字体回调状态、原生 Canvas 带引号/不带引号字族的实际字宽和原生回读的 font 字符串、WebView 隐藏文本的实际字宽。诊断不会联网，不改变谱面绘制方式；用以区分资源未加载和仅原生绘制层未生效。

微信 Page 实例自带 `renderer` 属性，值为 `webview` 或 `skyline`；不得将该属性用作乐谱排版模块缓存。阅读页使用独立的 `scoreRenderer` 字段，测试必须保留平台自带的 `renderer` 字段以捕获命名冲突。

字体保持 TTF 文本绘制：Barlow Semi Condensed 与 Bravura 内嵌于主包的 `shared/fonts.js`，在 `App.onLaunch` 中通过 `wx.loadFontFace({ global: true, scopes: ['webview', 'native'] })` 注册。阅读页等待注册完成后才挂载 Canvas，避免先创建画布再准备字体。全局注册结果跨页面复用，每个新 Canvas 仍分别校验字形；失败后允许重新注册并重建画布。自定义字族名称统一加引号。回调成功后，用当前 Canvas 在100px下测量高音谱号（67.1px）和全音符头（42.2px），允许原生注册短暂延迟；确认字形度量后才开始排版。

字体初始注册使用包内 Data URL，格式为 `data:font/truetype;charset=utf-8;base64,...`。MIME 和双作用域配置遵循[腾讯 Kuikly 的小程序字体指南](https://kuikly.tds.qq.com/DevGuide/miniapp-custom-font.html)，不使用代码包相对路径。[微信字体接口文档](https://developers.weixin.qq.com/miniprogram/dev/api/ui/font/wx.loadFontFace.html)规定基础库3.7.9起支持此来源，因此更旧基础库提示升级微信。实机曾在3.18.2报告成功回调后两个字形仍测得60/60，说明仍使用缺字回退字体；仅调整全局注册和画布创建顺序没有解决该设备问题。0.1.10 按腾讯指南修正 MIME 和同时注册 WebView/原生作用域后，该 Android 设备仍报告60/60，尚未解决原生字体问题；校验失败时保留页眉、诊断与重试入口，不下载任何外部资源，也不把缺字方框作为成功谱面。Canvas 字体声明保留显式字重（包括普通字重 `400`），与字体探针共用声明函数；普通字形省略 `normal`，保留字族引号。

`lazyCodeLoading: "requiredComponents"` 使组件和页面按需加载。导航和像素比读取兼容 `getWindowInfo`、`getSystemInfoSync`，二者失败时保留默认几何尺寸。缺少 `Intl.Collator` 时，共享排序按预生成的拼音键和数字段比较。构建时将 Unicode 属性正则展开为等价字符集，按需提供现代数组和字符串方法，不改变共享排版算法。

## 验证

构建后运行 `npm run typecheck:miniprogram` 和 `npm run test:miniprogram`，使用聚合内存守护执行且不得与其他重任务并行。测试使用短合成曲库，覆盖原生页面注册、平台保留属性、两种工程导入方式、搜索、收藏、采样索引的点击和拖动、错误重试，以及两种谱式的完整排版与绘制。

`view.test.mjs` 使用微信官方 WXML/WXSS 编译器和组件模拟器，并在 Chromium 中应用编译后的样式，按320px和390px宽度验证卡片、控件文字居中、导航尺寸和索引不超出视口；以完整26个字母和收藏分组检查紧凑间距、短屏显示、实际拖动命中及首、中、末组的顶端对齐。同时以相同的短合成曲库应用 `src/index.css` 及其导入样式，对比手机网页与小程序的卡片宽高、标题和标签字体、颜色、内边距及作者栏显示。检查原生按钮主题不再参与浏览控件、收藏按钮在右上角、谱式与翻页水平排列，以及禁用事件不改变状态。在独立 CommonJS 模块作用域中加载编译包，用实际字体和 Canvas 绘制两种谱式，并核对高音谱号、测试音符头的绘制与字宽；覆盖字体注册完成前不创建 Canvas、跨页面全局复用、字形缺失后重试、旧基础库升级提示，并禁止网络回退。测试字宽取自实际 TTF，截图保存在 `.tmp/miniprogram-visual/`。

对微信 CI 导出代码可执行：

```sh
python3 tools/run-low-memory.py env M3N_MINIPROGRAM_TEST_ROOT=/path/to/compiled node --test --test-concurrency=1 miniprogram/view.test.mjs
```

以上是本地兼容和渲染验证，不能代替微信客户端与具体 Android、iOS 设备的最终验收。微信接口以[官方文档 MCP](https://developers.weixin.qq.com/doc/mcp)为准。

## 完整运行时自动化的选择

2026-12-04 核对：优先使用[官方 `miniprogram-automator`](https://developers.weixin.qq.com/miniprogram/dev/devtools/auto/)连接已安装且登录的微信开发者工具。它可以跳转页面、读取页面状态、触发事件、注入 AppService 代码和调用微信接口，测试无需每次上传体验版。通过[CLI](https://developers.weixin.qq.com/miniprogram/dev/devtools/cli.html)执行 `cli auto --project <原生工程绝对路径> --auto-port 9420`，再用 `automator.connect({ wsEndpoint: 'ws://localhost:9420' })` 连接；需先开启工具的服务端口。它自动化的是桌面开发者工具，并不是独立的无头浏览器运行时。

Linux 可评估社区移植的[微信开发者工具](https://github.com/msojocs/wechat-web-devtools-linux)，其 README 声明提供 `bin/wechat-devtools-cli`。它依赖桌面环境，项目尚未安装或验证；不能把 Linux 移植版等同于官方支持。

纯浏览器方案 [wxa-runner](https://github.com/open-wxa/wxa-runner) 的仓库已声明停止提供代码、文档和 npm 包。本次检查仍可读取 npm 的0.14.0历史包及其依赖，但不代表项目恢复维护；提取器默认兼容上限是基础库3.7.0，新版需显式选择并验证。当前内嵌字体需要3.7.9起的 Data URL 支持，因此默认基础库不足以验收字体。另一个候选 [WxappRunner](https://github.com/lichaohuai/wxapp-runner) 基于 Electron，提供 DevTools 和 MCP，需要自行提供基础库；其 README 仅声明已有 macOS 验证，Windows/Linux 尚待完整验收，也不是已验证的 Playwright 无头替代。

`miniprogram-simulate` 与 Chromium 继续承担快速逻辑、样式和 Canvas 回归；完整开发者工具用于小程序生命周期和平台接口验证；Android 原生字体仍需少量真机验收。这三层的通过结果应分别记录，不互相替代。

### 包内字体兼容性调查（2026-12-04）

- [微信 `loadFontFace` 官方接口](https://developers.weixin.qq.com/miniprogram/dev/api/ui/font/wx.loadFontFace.html)：3.7.9 起支持 Data URL，`native` 作用域对应 Canvas 2D。成功回调仍不能替代当前画布的字宽校验。
- [腾讯 Kuikly 官方示例](https://kuikly.tds.qq.com/DevGuide/miniapp-custom-font.html)：包内 TTF 转 `font/truetype;charset=utf-8` Data URL，同时启用 `webview`/`native`，字体完成后清除测量缓存、重新排版。此项目在注册后才创建画布和排版测量缓存。
- [公开问题 #316](https://github.com/xiaweiss/miniprogram-bug-report/issues/316)：报告网络字体重复请求及缓存问题，提供转 Data URI 的规避方法；它支持包内路线的可行性，但没有证明本项目 Android 3.18.2 的具体原因。
- [Android 真机 Data URL 失效案例](https://github.com/ChrisChan13/wxml2canvas-2d/issues/27#issuecomment-3168186257)：维护者实测开发者工具支持 Data URL 与 HTTPS，但真机 Canvas 的 Data URL 字体不生效，HTTPS 正常。与本项目证据相符；这是具体设备上的社区复现，不代表所有 Android 都不支持。
- [公开问题 #22](https://github.com/MengXi-Studio/unix-ui/issues/22)：裸 base64 被当成无效 URL。此项目已使用 `url("data:...")`，故不属于该原因。

`b45b9af4` 的 Android 实机诊断已进一步缩小范围：微信8.0.80、基础库3.18.2，两个字体回调均为 `loaded`；WebView 的 Bravura 字宽为67.1/42.2，与 TTF 一致，但原生 Canvas 在带引号和不带引号的字族声明下都为60.0/60.0。因此已确认该设备上字体资源与 WebView 注册正常，故障位于原生 Canvas 的字体加载/注册路径，不能继续把成功回调视为原生注册成功。之前相同字体的 HTTPS 来源曾在用户设备上生效。

用户要求纯代码包离线，不开通云开发。Data URL 字宽校验失败后，阅读页将包内相同 TTF 字节写入微信用户目录，尝试仅在 `native` 作用域注册本地文件；失败后尝试 `wx.createBufferURL` 生成的微信本地内存 URL。只接受微信本地协议或内部 `usr`/`tmp` URL，拒绝外部地址，不调用网络下载。每轮测量先切换到系统字族再设置 Bravura，避免相同 `font` 字符串保留先前解析出的回退字体；每个候选都在实际 Canvas 中验证67.1/42.2；成功后跨阅读页复用，失败的内存 URL 立即释放。诊断保留各候选的注册状态与字宽。文件名包含字体字节指纹以免复用旧子集。

这两种本地传输属于兼容性探测：官方 `loadFontFace` 明确列出 HTTPS 和 Data URL，没有承诺本地文件及内存 URL 可用。代码包、真实 TTF 字节和控制流程可在本地验证，但是否解决该 Android 设备的问题仍须实机结果确认。全部失败时继续保留错误和完整诊断，不显示缺字谱面，不改用图片或路径，也不接入云服务。

不将社区讨论或 Chromium 通过当作 Android 真机通过，不使用第三方字体资源或改变 Canvas 文本绘制方式。

### 独立字体观测页

`pages/reader/font-diagnostic/index` 仅调用微信字体和 Canvas 接口，不加载曲库、谱源、解析器或排版器。首页的临时“字体测试”按钮和阅读错误页的“深入字体诊断”均可进入并复制报告；这些入口会保留当前会话的字体缓存，报告明确标记为非冷启动。不需要预览码。点击“下次启动独立诊断”后，彻底结束微信进程再打开小程序，`App.onLaunch` 消费一次性的本地标志并跳过常规字体注册，首页跳转至诊断页，避免正常读谱注册污染诊断。诊断后返回首页正常使用；后续冷启动恢复常规加载。

当前 v6 按用户授权直接调用 `wx.loadFontFace`，引用 `https://score.cheesefans.com/fonts/BarlowSemiCondensed-Medium.ttf` 与 `Bravura.ttf`（附字体指纹查询参数），不调用 `wx.request` / `wx.downloadFile`，也不修改合法域名和域名校验设置。页面局部注册到WebView/native后，再取得页面/组件的Canvas，分别记录缺字对照、Bravura期望字宽67.1/42.2、Barlow字宽及实绘像素摘要；失败回调原样保留，用于区分域名拒绝、网络/资源失败与字体未生效。独立冷启动仍可跳过App的包内注册。正常读谱加载不在此次测试中改动。v1–v5结果及当前HTTPS测试边界见 [原生字体诊断记录](WECHAT_NATIVE_FONT_DIAGNOSIS.md)。

`c1d52d9b` 的 v1 独立冷启动报告（同一 Android 17 / 微信8.0.80 / 基础库3.18.2）中，两种 TTF 解码后的字节数和指纹均匹配构建；单独注册 Bravura、不同 MIME、别名和字体顺序均返回 `loaded`，原生字宽始终60/60，两个音乐字符的像素指纹始终与注册前相同。重置 Canvas 与新建离屏 Canvas 均无变化；Barlow 也没有呈现字体替换的字宽变化。这支持故障发生在原生字体生效之前，而不是谱面排版或单纯字宽测量错误；仍不能证明微信内部的具体失败位置。

v1 页面实验始终使用 `global: true` 和 `url("DataURL")`。官方文档明确全局生效须从 `app.js` 调用，因此不能把 v1 的页面调用视为已验证正确的全局注册。v2 改为先测试同页的 `global: false`、直接传原始 Data URL，再逐项对照 URL 包装、默认/显式作用域和原生字体名的带引号/无引号形式，维持相同字族和字体字节，避免别名缓存干扰；`global: true` 的页面调用只保留为对照。报告标记首次字宽通过的步骤；此后的成功可能来自缓存，不能证明所有配置都有效。额外以同一个仅4字节的无效 TTF 分别调用 `native` 与 `webview`，记录其失败或成功回调，检验回调是否反映真实字体解析；负对照不作为可用字体或谱面使用。全部资源仍来自包内，没有网络请求。

报告实时显示并输出控制台，包含当前构建标识；不记录设备 ID、凭据或完整 base64，不上传日志。离开页面后停止后续实验。此页面用于定位 `7d5f406e` 真机中本地文件及内存 URL 均被 `ERR_UNKNOWN_URL_SCHEME` 拒绝、Data URL 只在 WebView 生效的问题；不把新增观测当作已修复，也不重复尝试已知失败的本地 URL。


### 与 wxml2canvas-2d 的对照

检查其当前 main 分支：[字体示例](https://github.com/ChrisChan13/wxml2canvas-2d/blob/main/tools/demo/pages/font/index.js)与 [iconfont 示例](https://github.com/ChrisChan13/wxml2canvas-2d/blob/main/tools/demo/pages/iconfont/index.js) 都从 HTTPS 加载 TTF，后者显式传入 `scopes: ['native']`；[Canvas 绘制代码](https://github.com/ChrisChan13/wxml2canvas-2d/blob/main/src/canvas.js) 用 `font-weight font-size font-family` 完整声明，再调用 `fillText`，未使用另一套包内字体注册能力。其 [issue #27](https://github.com/ChrisChan13/wxml2canvas-2d/issues/27#issuecomment-3168186257) 仍记录了真机 Data URL 不生效、HTTPS 生效的现象，不能把示例支持自定义字体等同于解决了纯离线兼容问题。

`045dd8a7` 的 v2 普通会话报告中，原始 Data URL、URL 包装、局部/全局标志、默认/显式作用域均未改变60/60与缺字像素。关键负对照：同一个只有4字节的无效 TTF，`native` 在约1ms内回调 `loaded`，`webview` 回调 `error`。这证明当前设备的原生成功回调不能证明字体被正确解析；报告不是独立冷启动，不能据此排除所有缓存影响。

源码对照还发现本项目原生适配器原先主动省略普通字重 `400`。v3 用 `miniCanvasFont` 统一探针、排版测量和实际绘制，保留显式字重，与参考项目的格式保持一致。诊断在注册前后列出省略字重、显式400、显式normal400、带引号/不带引号六种声明，并读取不同声明绘制的像素。此修正消除了一个未覆盖的兼容性差异；是否解决 Android 字体问题仍需实机字宽与像素结果确认。

后续 v3 独立冷启动实测已确认：上述六种声明全部60/60，像素与注册前相同，显式字重没有解决问题；无效 TTF 在 native 回调 loaded、webview 回调 error 的差异也再次复现。停止重复这些参数组合。[完整证据、最小负对照与结论边界](WECHAT_NATIVE_FONT_DIAGNOSIS.md)用于后续追查。当前仍没有验证通过的纯离线修复。
