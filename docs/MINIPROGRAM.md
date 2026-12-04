# 微信小程序

小程序提供曲库、简谱与五线谱阅读、实时播放、PNG 导出、节拍器及半音阶口琴音阶图。主包包含曲库与练琴工具，阅读器位于 `pages/reader` 分包；创作和文档继续使用网站。

## 构建与体验版

`npm run build:miniprogram` 将原生工程和共享乐谱代码打包到 `miniprogram/dist/`。构建后在微信开发者工具导入 `miniprogram/`，工程配置的 `miniprogramRoot: "dist/"` 会加载构建产物；也可单独导入 `miniprogram/dist/`，其中的工程配置使用 `miniprogramRoot: "./"`。不要将源码目录设为小程序根目录，源码不包含运行所需的共享模块。

工程已配置实际 AppID。曲库和 gzip 谱源仍由微信代码包提供，不使用公网 CDN、GitHub、jsDelivr，也不需要云开发。Barlow Semi Condensed 与 Bravura 从自有域名 `score.cheesefans.com/fonts/` 通过 `wx.loadFontFace` 直接加载，字体加载不调用 `wx.request` / `wx.downloadFile`。独立网络检查会调用 `wx.request`，不会改变曲库来源。首次使用字体需要网络；微信字体缓存是否持久化由客户端决定，不承诺离线可用。谱源使用 `.br` 后缀保留字节，读取后用 gzip 解码。阅读分包包含共用排版代码和 Canvas 适配，引用主包唯一的字体注册模块；注册模块只含地址和字体指纹，不再内嵌 Data URL。构建检查每包不超过2 MiB、总大小不超过20 MiB；上传后仍须核对微信编译后的包大小。播放使用 `wx.createWebAudioContext`、共享 SpessaSynth 内核和 `WXWebAssembly` Vorbis 解码；五种 SF3 与网页字节一致，钢琴和其他乐器分别放入 `tone-piano`、`tone-instruments` 分包，使用 `require.async` 按需加载并验证 CRC32。合成音色无需下载。普通读谱不加载播放运行时。构建图标需要系统 `rsvg-convert`，图标由网页的 `ScoreControlIcon` 生成，不维护第二套图形。

构建完成后可以通过 `miniprogram-ci` 编译、预览和上传。上传产生开发版本，体验版设置及体验成员由具有权限的微信账号管理。微信 CI 编译成功只代表代码包可上传，不能代替真机启动验证；可用 `miniprogram-ci.getCompiledResult` 导出实际编译代码并运行本地视图测试。

## 曲库与阅读

曲库和谱源由网站的相同源码生成。曲库支持搜索、收藏、分类和首字母分组，复用共享搜索及排序算法，偏好保存在设备本地。曲目呈白色描边卡片，复用手机网页的最小高度80px与12px间距，元数据换行时自然增高；触屏布局隐藏作者栏；宽屏按与网页相同的最小卡片宽度排列成多列。标题和元数据居中，右上角保留44px收藏按钮点击区。首次使用提示可关闭，关闭状态保存在设备本地。

分类和首字母模式在结果不少于12首时都显示右侧索引。索引生成、容量计算、紧凑间距和拖动命中统一由 `@m3n/score-core/library` 提供，与网站共用；平台层仅负责测量视口和调用滚动接口。首字母模式每个分组只显示一个字母，不采样；每项最高18px，空间不足时同步缩小间距和文字，完整保留所有字母。分类模式按当前列表实际顺序取每首歌的标题拼音首字母，先以18px紧凑间距按可用高度计算容量，超出后才均匀采样，保留首尾。有收藏时，两种模式都在索引开头保留独立的 ★ 入口，定位到收藏分组。点击和上下拖动都按实际格高定位，并显示当前字母。字母序直接定位分组标题，标题顶边对齐固定栏下沿；末组至少占据一屏内容高度，使最后的分割线也能滚到可见区域顶端。索引点击和拖动均立即定位，不叠加点击动画。索引使用普通视图，不继承原生按钮主题。窗口变化、搜索、收藏和切换模式都会更新索引；高度计算扣除底部安全区，分类模式保留分类内的曲目顺序。

阅读页可切换简谱与五线谱、分页与连续浏览，并切换歌词、小节号、力度模式及屏幕常亮。顶部是谱式和沉浸阅读，底部是播放与进度栏；更多菜单提供阅读设置和 PNG 导出，导出后可预览、保存到相册。播放设置包括速度、移调、六种音色与随谱节拍器；播放时高亮音符、跟随页码和滚动位置，手动滚动后可恢复跟随，点按音符可定位播放。暂停拖动进度只加载音色和定位，不自动发声；隐藏或卸载页面会停止播放。它复用网站的完整布局求解，通过当前设备 Canvas 测量字体并绘制；正常显示时曲目标题只保留在谱面中，加载和错误状态仍显示标题。页眉左侧显示品牌图标、「谱间」和8位构建提交 hash，点击品牌返回曲库。hash 在构建时从 Git 读取；有未提交修改时加 `+` 标识，发布包必须从已提交源码重新构建并核对 hash。两页共用 `miniprogram/pages/library/brand-icon.png`，该图也用于微信头像。

导航、谱式切换、翻页、收藏和重试使用带 `aria-role="button"` 的可点击 `view`，由自身 Flex 布局和独立文字节点控制居中；禁用状态同时提供 `aria-disabled` 和事件入口检查。普通浏览控件不使用原生 `button` 的主题，避免真机的默认宽度、边距影响布局。谱式与翻页控件固定为水平排列，收藏保留卡片右上角44px点击区。

## 启动和兼容性

曲库与阅读页均先注册 Page，再在生命周期内加载依赖。曲库使用独立的 `shared/library.js`，不引入解析器或排版器。阅读页先加载轻量设置，随后在可捕获错误的范围内加载 `shared/score.js` 和阅读分包的 `rendering.js`。文件、模块、字体和画布初始化失败时保留页眉、构建 hash 与重试入口。字体加载失败或字宽校验失败时显示错误和重试入口，不再提供临时字体诊断页面、报告或隐藏探针。

微信 Page 实例自带 `renderer` 属性，值为 `webview` 或 `skyline`；不得将该属性用作乐谱排版模块缓存。阅读页使用独立的 `scoreRenderer` 字段，测试必须保留平台自带的 `renderer` 字段以捕获命名冲突。

字体保持 TTF 文本绘制：在 `App.onLaunch` 中通过 `wx.loadFontFace({ global: true, scopes: ['webview', 'native'] })` 注册自有域名的两个字体，地址附带生成时的字节指纹以更新缓存，字重分别为500和400。阅读页等待注册完成后才挂载 Canvas，避免先创建画布再准备字体。全局注册结果跨页面复用，每个新 Canvas 仍分别校验字形；注册最多等待10秒，失败可重试。此路径不受 Data URL 的3.7.9最低版本限制。

回调成功后，用当前 Canvas 在100px下测量高音谱号（67.1px）和全音符头（42.2px），允许原生注册短暂延迟。每项允许0.5px舍入误差：Android v6实测整数67/42应通过，缺字回退60/60仍失败。确认字形度量后才开始排版，失败时保留页眉、错误与重试入口。Canvas 字体声明保留显式字重（包括普通字重 `400`），与字体探针共用声明函数；普通字形省略 `normal`，保留字族引号。已失败的 Data URL、本地文件和内存 URL 恢复分支已移除。

`lazyCodeLoading: "requiredComponents"` 使组件和页面按需加载。导航和像素比读取兼容 `getWindowInfo`、`getSystemInfoSync`，二者失败时保留默认几何尺寸。缺少 `Intl.Collator` 时，共享排序按预生成的拼音键和数字段比较。构建时将 Unicode 属性正则展开为等价字符集，按需提供现代数组和字符串方法，不改变共享排版算法。

## 验证

构建后运行 `npm run typecheck:miniprogram` 和 `npm run test:miniprogram`，使用聚合内存守护执行且不得与其他重任务并行。测试使用短合成曲库，覆盖原生页面注册、平台保留属性、两种工程导入方式、搜索、收藏、采样索引的点击和拖动、错误重试，以及两种谱式的完整排版与绘制。

`view.test.mjs` 使用微信官方 WXML/WXSS 编译器和组件模拟器，并在 Chromium 中应用编译后的样式，按320px、390px和768px宽度验证卡片、控件文字居中、导航尺寸和索引不超出视口；以完整26个字母和收藏分组检查紧凑间距、短屏显示、实际拖动命中及首、中、末组的顶端对齐。同时以相同的短合成曲库应用 `src/index.css` 及其导入样式，对比手机网页与小程序的卡片宽高、标题和标签字体、颜色、内边距及作者栏显示。检查原生按钮主题不再参与浏览控件、收藏按钮在右上角、谱式与翻页水平排列，以及禁用事件不改变状态。在独立 CommonJS 模块作用域中加载编译包，用实际字体和 Canvas 绘制两种谱式，并核对高音谱号、测试音符头的绘制与字宽；覆盖字体注册完成前不创建 Canvas、跨页面全局复用、字形缺失后重试、不受Data URL版本限制、失败/超时重试，以及Android整数舍入；浏览器测试拦截自有域名请求并返回本地同源TTF，不依赖外网。测试字宽取自实际 TTF，截图保存在 `.tmp/miniprogram-visual/`。

对微信 CI 导出代码可执行：

```sh
python3 tools/run-low-memory.py env M3N_MINIPROGRAM_TEST_ROOT=/path/to/compiled node --test --test-concurrency=1 miniprogram/view.test.mjs
```

以上是本地兼容和渲染验证，不能代替微信客户端与具体 Android、iOS 设备的最终验收。微信接口以[官方文档 MCP](https://developers.weixin.qq.com/doc/mcp)为准。

## 完整运行时自动化的选择

2026-12-04 核对：优先使用[官方 `miniprogram-automator`](https://developers.weixin.qq.com/miniprogram/dev/devtools/auto/)连接已安装且登录的微信开发者工具。它可以跳转页面、读取页面状态、触发事件、注入 AppService 代码和调用微信接口，测试无需每次上传体验版。通过[CLI](https://developers.weixin.qq.com/miniprogram/dev/devtools/cli.html)执行 `cli auto --project <原生工程绝对路径> --auto-port 9420`，再用 `automator.connect({ wsEndpoint: 'ws://localhost:9420' })` 连接；需先开启工具的服务端口。它自动化的是桌面开发者工具，并不是独立的无头浏览器运行时。

Linux 可评估社区移植的[微信开发者工具](https://github.com/msojocs/wechat-web-devtools-linux)，其 README 声明提供 `bin/wechat-devtools-cli`。它依赖桌面环境，项目尚未安装或验证；不能把 Linux 移植版等同于官方支持。

纯浏览器方案 [wxa-runner](https://github.com/open-wxa/wxa-runner) 的仓库已声明停止提供代码、文档和 npm 包。本次检查仍可读取 npm 的0.14.0历史包及其依赖，但不代表项目恢复维护；提取器默认兼容上限是基础库3.7.0，新版需显式选择并验证。其默认基础库早于此前Data URL测试要求的3.7.9，不能用来解释3.18.2上的字体实现；当前改用HTTPS。另一个候选 [WxappRunner](https://github.com/lichaohuai/wxapp-runner) 基于 Electron，提供 DevTools 和 MCP，需要自行提供基础库；其 README 仅声明已有 macOS 验证，Windows/Linux 尚待完整验收，也不是已验证的 Playwright 无头替代。

`miniprogram-simulate` 与 Chromium 继续承担快速逻辑、样式和 Canvas 回归；完整开发者工具用于小程序生命周期和平台接口验证；Android 原生字体仍需少量真机验收。这三层的通过结果应分别记录，不互相替代。

### 字体方案验收

用户已确认 `0.1.19`（`501f591d`）的HTTPS字体方案正常，保留到正式读谱流程。此次未改微信合法域名或关闭域名校验；首次使用字体仍需要网络。

临时字体测试按钮、独立诊断页、冷启动测试标志和跳转、复制报告、WebView隐藏探针，以及两字形实验字体和生成工具均已移除。App启动直接预加载正常字体；每个新Canvas仍校验Bravura字宽，接受Android的整数67/42，拒绝60/60缺字回退。加载失败可在阅读页重试。

此前v1–v7的定位过程与HTTPS实测记录归档于[原生字体诊断记录](WECHAT_NATIVE_FONT_DIAGNOSIS.md)，供查阅；归档中的实验入口不再随小程序发布。

## 自有域名 request 检查

曲库和阅读页右上角「••• → 检查网络连接」会实际执行 `wx.request`，GET `https://score.cheesefans.com/score-catalog.json`，10秒超时。弹窗显示 URL、耗时、HTTP状态、是否为有效曲库 JSON 和微信错误；重复点击共享在途请求，结束后可重新检查。App 启动也会执行一次并记录 `[score-request]`，不影响本地曲库或字体加载。未添加微信合法域名或关闭域名验证，不能将 `loadFontFace` 成功等同于 `request` 获准。

2026-12-04：工作区 curl 实测200并返回曲库 JSON；Python urllib 的同地址请求返回403，说明客户端请求可能得到不同响应。两者均不能代表微信真机结果，需以上述原生入口的报告为准。自动测试覆盖成功、非JSON、HTTP错误、域名拒绝和超时；真机结果待用户验证。

播放测试实际解码五种 SF3 并检查有限PCM与输出限幅，另验证暂停取消、定位、速度、移调频率、随谱节拍器以及原生页面关闭/重试。核心4.3在暂停定位时会把时钟改成下一个MIDI事件，原生适配器保留请求的精确时间；不改变网页播放器。原生 Canvas 高亮按事件、反复遍次和连音槽匹配，显示设置不更换播放文档。
