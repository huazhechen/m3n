# 原生 Canvas 包内字体诊断（Android / iOS）

记录日期：2026-12-04。**归档：用户已确认0.1.19（`501f591d`）的HTTPS字体方案正常，保留正常读谱加载和字宽校验，删除临时实验功能。** 本文保留当时的复现步骤和证据；文中提到的独立诊断页、冷启动入口、隐藏探针、两字形实验字体及生成工具均已从当前代码移除。历史工具可从对应Git版本查阅。

## 当前结论

自有域名HTTPS已取得与包内Data URL不同的结果：v6独立冷启动的页面和组件Canvas均显示Bravura67/42、Barlow92/304，真实字体已生效。v7修正整数舍入误判，正常读谱复用地址与校验，不再尝试已失败的本地恢复。下述离线失败证据继续保留。

已测的 Android 和 iOS 设备的原生 Canvas 2D 均没有呈现包内 Data URL 中的 Bravura 和 Barlow 字体。`loadFontFace` 的成功回调不能作为这台设备上字体可用的依据。问题已收敛到原生字体加载、注册或使用路径；尚未获得该版本的内部实现证据，不能进一步指定微信内部的失败函数，也不能推广为所有客户端均不支持此功能。

v1–v5约束为纯代码包离线、不使用外部字体或云开发、保留Canvas文本绘制。用户在v5后授权独立诊断页通过 `wx.loadFontFace` 直接加载自有域名HTTPS字体，不经过下载接口；v6收到成功实测后，正常读谱改用相同HTTPS地址。

## 已复现环境

| 项目 | 值 |
| --- | --- |
| 微信 | 8.0.80；host version 671109183 |
| 基础库 | 3.18.2 |
| 设备 | Xiaomi 24129PN74C；Android 17；arm64-v8a |
| Canvas | 页面内 `type="2d"`；另测独立 OffscreenCanvas |
| 最后已回报诊断包 | 0.1.18；`ef86e6b5`；字体诊断 v6 |
| 启动条件 | 独立冷启动，App 未提前注册字体，未加载谱源或排版器 |
| Bravura | TTF，174516 字节，FNV-1a `3f9c8d25` |
| Barlow Semi Condensed | TTF，105560 字节，FNV-1a `f8e6cc80` |

运行时解码的字体字节数与指纹均匹配构建数据；TTF 签名为 `[0,1,0,0]`。此前相同设备的 WebView 已测得 Bravura 正确字宽67.1/42.2；相同字体通过 HTTPS 加载也曾在该设备生效。当时HTTPS不符合纯离线约束；v5后用户已授权自有域名HTTPS，v6实测通过后接入正常读谱。

## v3 冷启动结果

两个测试字符为 U+E050（高音谱号）与 U+E0A2（全音符头），100px 时预期字宽67.1/42.2。

| 观测 | 结果 |
| --- | --- |
| 原始 Data URL / `url("DataURL")` | 均回调 loaded；实际字宽60/60 |
| 页面局部注册 / 页面 global 对照 | 均为60/60；global 页面调用不替代 App 注册验证 |
| 显式 native / webview+native / 默认 scopes | 均为60/60 |
| `font/truetype;charset=utf-8` / `font/ttf` | 均为60/60 |
| 无字重 / 400 / normal 400，分别带引号或不带引号 | 六种形式全部60/60 |
| 注册回调后立即 / 100ms / 600ms | 没有改变 |
| 重置画布 / 新建离屏画布 | 没有改变 |
| 绘制后的音乐字符像素 | 两字符均与注册前相同：ink 1112，边界 `[38,69,81,152]`，alphaHash `226532c5` |
| Barlow | 回调 loaded，但测试字宽未变化 |
| 4字节无效 TTF，native | 约1ms后仍回调 loaded；字符为缺字回退 |
| 相同无效 TTF，webview | 回调 error / `A network error occurred` |

因此，显式字重修正**没有解决这台设备的问题**。这也不是仅有 `measureText` 的误报：实际绘制像素没有变化。

v1 曾以新的字族别名、不同字体注册顺序进行试验，均未生效。0.1.12 的代码包字体写入本地文件、内存 URL 两条路径均被 `ERR_UNKNOWN_URL_SCHEME` 拒绝；不重复把这些路径当作已支持的修复。

## 最小负对照

以下示例不需要外部文件、字体库、谱源、画布或网络。它只复现两种作用域对同一个无效字体的回调差异；不是对合法字体渲染成功与否的完整验收。

```js
async function compareInvalidFontScopes() {
  const source = 'data:font/ttf;base64,AAEAAA==' // 仅4字节，不是完整字体
  for (const scope of ['native', 'webview']) {
    await new Promise(resolve => {
      wx.loadFontFace({
        family: 'M3NInvalidControl', source, global: false, scopes: [scope],
        success: result => console.log(scope, 'success', result),
        fail: result => console.log(scope, 'fail', result),
        complete: resolve,
      })
    })
  }
}
```

该设备输出 native success / loaded，随后 webview fail / error。这说明成功回调不能替代真实字宽与像素验收；不能仅凭该负对照推断所有合法 Data URL 都会失败。

## 上游材料与限制

- [微信官方 loadFontFace 文档](https://developers.weixin.qq.com/miniprogram/dev/api/ui/font/wx.loadFontFace.html)包含标准顶层 `scopes` 参数，`native` 用于 Canvas 2D；3.7.9起支持 Data URL。不能引用旧文档宣称 Canvas 一概不支持自定义字体。
- [wxml2canvas-2d 的 iconfont 示例](https://github.com/ChrisChan13/wxml2canvas-2d/blob/main/tools/demo/pages/iconfont/index.js)采用 HTTPS 字体；其[作者回复](https://github.com/ChrisChan13/wxml2canvas-2d/issues/27#issuecomment-3168186257)记录过真机 Data URL 不生效、HTTPS 生效。示例支持字体不能证明已解决包内字体兼容问题。
- 已取得的旧基础库3.7.0早于 Data URL 支持版本，不能据其实现判断3.18.2的分支行为。此次未取得可验证的3.18.2实现，不声称已定位内部源码根因。
- 本地与官方编译包的44项测试验证了应用控制流程、声明格式、字节完整性和诊断记录，不运行 Android 原生字体引擎，不构成真机修复证据。

后续应基于新的证据推进，例如同一最小程序在其他客户端版本上的对照、相应版本的实现或官方确认。无需重复当前设备上的同类字族、字重、MIME 和延时组合。

## v4 精简对照（Android 冷启动四项均失败）

v3 已排除的字重、引号、MIME、作用域和反复延时组合不再重复。首页的临时测试入口保留，一次运行只注册两个字体并输出四项结果：

| 来源 | 页面 Canvas | 自定义组件 Canvas |
| --- | --- | --- |
| 原始 Bravura（174516字节） | 字宽及实绘像素 | 字宽及实绘像素 |
| M3NProbeTiny（1424字节，仅两个测试字形） | 字宽及实绘像素 | 字宽及实绘像素 |

对照依据为 [issue #27 的注册示例](https://github.com/ChrisChan13/wxml2canvas-2d/issues/27#issuecomment-3167127406)以及该项目 `99c432e9791d8a98ceff32aa4490ec8f30e2a0fb` 中的组件查询及 Canvas 初始化流程：原始 `data:font/ttf;charset=utf-8;base64,...`、`scopes: ['native']`，不传 global/desc；用 Promise 等待实际回调，两次注册结束后等待600ms，再分别通过页面/组件自身的 `createSelectorQuery` 取得 Canvas 并调用 `getContext('2d')`。两边均按 DPR 初始化、使用显式400字重，保证比较中只有组件上下文不同。此处是最小独立复现，没有引入完整第三方排版库或其 HTTP 字体来源。

该 issue 后续的[作者说明](https://github.com/ChrisChan13/wxml2canvas-2d/issues/27#issuecomment-3168186257)和用户回复仍是“真机 Data URL 不生效、HTTPS 生效，重启解决开发工具问题”，没有确认纯离线真机修复。不能把 v1.3.8 的 transform 修复当作字体修复。

每个 Canvas 额外绘制一个不存在的字族作为缺字对照，报告四项 `widthPass` 及两字形的 alpha 像素摘要、与缺字对照是否相同。回调状态和运行时解码字节校验保留，但不再逐阶段复制完整字体声明。报告不包含字体 base64 或设备标识。

子集由 `tools/prepare-font-diagnostic.py` 生成，重命名以遵守原字体的保留名称约束、减少缓存冲突；生成校验保证两个字形的轮廓、advance及 unitsPerEm 完全保留。它也改变字体表结构和内部字族，成功时只能证明这种小子集可用，不能单独证明存在某个体积阈值。当前会话可能已有完整字体缓存，需继续在报告中区分冷启动；“下次启动独立诊断”仍有效。同一 Android 设备已回报四项均失败；详见下表。


## 补充：iOS v3 冷启动结果

用户在同一构建 `3a071490` 补充了 iPad16,1 的实测：微信8.0.78、基础库3.17.6、系统报告 iOS27.2.1、DPR2。两个字体的字节和哈希仍与包内文件匹配。

Bravura 注册前后所有组合均为100/63.379，与该设备的 sans-serif/serif/monospace 音乐字符对照完全相同；Barlow 的拉丁字宽88.867/377.539也没有变化。两个音乐字符的像素分别为 ink6006、hash `395c1056` 和 ink2162、hash `dfed6161`，从注册前到最终画面保持一致。不存在的字族及无效字体同样得到这些字宽和像素。因此，即使系统回退能显示不同的音乐符号，也没有证据表明 Bravura 加载成功。

与 Android 一样，4字节无效字体在 native 作用域回调 loaded，而 webview 回调 error；重置画布和独立离屏 Canvas 均没有改变。现有证据不再仅限 Android，但两个设备使用不同客户端、基础库和系统，仍不能据此确认微信内部的单一根因。v4 四项实验继续适用于两边，不增加已重复过的参数排列。


### v4 Android 实测

构建 `9f5f7af0`，仍为微信8.0.80 / 基础库3.18.2 / Android17 / Xiaomi24129PN74C，独立冷启动，App 未提前注册字体。

| 字体 | 字节校验 | 页面 Canvas | 组件 Canvas |
| --- | --- | --- | --- |
| Bravura 174516字节，`3f9c8d25` | 通过 | 60/60，widthPass=false | 60/60，widthPass=false |
| M3NProbeTiny 1424字节，`b3b80496` | 通过 | 60/60，widthPass=false | 60/60，widthPass=false |

两次注册均回调 loaded。所有字形像素均与缺字对照一致（DPR3.25：ink11032、hash `6ffbee6f`），不是仅字宽接口未刷新。将体积缩至1.4KB、改为组件上下文、注册后再取得绘图上下文均未解决本机问题；停止重复这些参数组合。此对照不能证明所有字体文件结构均无问题，但不支持继续把大文件作为主要解释。

## 直接本地字体方法（v5 Android 实测：接口不存在）

用户提供的[《做了个「句拾」小程序，最难的不是业务，是字体》](https://jishuzhan.net/article/2088108940960612353)提出 `canvas.loadFont(USER_DATA_PATH里的文件)`，并要求先设置画布尺寸、使用返回的实际字族名。这与此前将本地文件 URL 传给 `wx.loadFontFace` 不同，是此前没有验证的入口。

2026-12-04重新核对官方文档：

- [小程序 Canvas](https://developers.weixin.qq.com/miniprogram/dev/api/canvas/Canvas.html)的方法表没有列出 `loadFont`；对应的 `Canvas.loadFont.html` 返回404。因此不能把文章中的方法视为已证实的小程序标准接口。
- [小游戏 wx.loadFont](https://developers.weixin.qq.com/minigame/dev/api/render/font/wx.loadFont.html)明确支持本地路径/代码包路径，返回字族字符串或null。这是小游戏文档，不能自动推导普通小程序也有同名能力。
- [小程序 wx.loadFontFace](https://developers.weixin.qq.com/miniprogram/dev/api/ui/font/wx.loadFontFace.html)仍明确 native 用于Canvas2D，3.7.9起支持DataURL，未写只限WebView。因此文章将 native 归为旧Canvas的说法不采用。

v5只探测两种真实对象上的方法属性（页面/组件 `canvas.loadFont`、全局 `wx.loadFont`），并附带 `wx.canIUse` 结果。`canIUse`不代替实际属性检查。没有方法时立即结束，不写文件、不调用 `loadFontFace`；有方法时才将包内两字形子集写入 USER_DATA，读回验证字节/指纹，尝试直接本地注册。两个 Canvas 都先完成尺寸及上下文初始化，后续不重设尺寸。

只接受接口返回的非空字族字符串，绝不以猜测的family掩盖null/失败。按返回字族绘制，120ms检查字宽及像素，失败时再观察到600ms；首次通过后结束其他候选，避免将已生效缓存算作后续API成功。保留冷启动入口，不接入正常乐谱链路，不引入网络字体。测试验证不存在方法、返回null、读回损坏、取消与返回字族使用等控制流程，不代替真机能力证明。


### v5 Android 冷启动回报

构建 `288128b1`，微信8.0.80 / 基础库3.18.2 / Android17 / Xiaomi24129PN74C，独立冷启动，App 未提前注册字体。46ms内完成能力检查：

| 检查 | 实际结果 |
| --- | --- |
| `typeof wx.loadFont` | `undefined` |
| `wx.canIUse('loadFont')` | `false` |
| `wx.canIUse('Canvas.loadFont')` | `false` |
| 页面 Canvas / Context 的 `loadFont` | 均为 `undefined` |
| 组件 Canvas / Context 的 `loadFont` | 均为 `undefined` |

未写文件，也未调用 `loadFontFace`。这直接否定该文章的本地直载方法在当前小程序运行环境中可用，不能用小游戏文档为普通小程序的接口可用性背书；也不能仅凭这一个设备推断文章作者的所有运行环境。

至此，已有证据覆盖包内字体字节、大小字体、字族与字重、注册与画布时序、页面/组件/离屏上下文、原生与WebView回调、实际像素，以及本地文件/内存URL/直接字体API。已测纯离线路径均未在该Android设备取得正确的原生Canvas字形；iOS v3也未取得正确字形，但尚无iOS v5能力回报。不要再声称只是漏加某个已测试参数，也不把“已测路径失败”扩大为“所有微信版本都不支持”。

后续需要新的运行时或实现证据（如支持版本的最小复现、当前基础库实现或官方确认），而非再次排列现有参数。截至v5，尚无通过的纯离线方案；后续用户授权自有域名HTTPS，并取得下述v6成功证据。


## v6：自有域名直接 HTTPS 字体测试

用户确认推送Git会触发正式域名自动部署，并授权直接用字体接口测试，不先修改微信合法域名设置。本轮不再尝试不存在的 `loadFont`，而使用小程序标准 `wx.loadFontFace`：

```js
wx.loadFontFace({
  family: 'Bravura',
  source: 'url("https://score.cheesefans.com/fonts/Bravura.ttf?v=3f9c8d25")',
  scopes: ['webview', 'native'],
  desc: { style: 'normal', weight: '400' },
  success: console.log,
  fail: console.error,
})
```

Barlow同样引用本域名的 `BarlowSemiCondensed-Medium.ttf?v=f8e6cc80`，weight为500。不调用 `wx.request`、`wx.downloadFile` 或本地文件接口；不关闭域名校验、不预先认定此字体API必须添加下载合法域名。原样保留回调，真机决定该环境是否存在域名限制。

每个字体最多等待10秒回调；两次注册完成后等待600ms，再创建两个Canvas上下文，记录实际字宽、缺字对照与像素摘要。`musicPass`要求两个Bravura字宽均正确，Barlow额外保留字宽及与缺字对照的变化；回调成功不代表字体生效。该测试仅在首页临时字体测试入口中执行，正常App/读谱仍用原来的包内字体链路，避免未经真机确认直接替换产品路径。


### v6 Android成功与v7集成

用户回报`ef86e6b5`（0.1.18）：Android17、Xiaomi24129PN74C、微信8.0.80、基础库3.18.2，独立冷启动。Barlow与Bravura分别在1214ms与2489ms回调loaded；页面与组件Canvas结果一致：

| 检查 | 缺字对照 | 实际字体 |
| --- | --- | --- |
| Bravura两字形，100px | 60/60 | 67/42 |
| Barlow iiii/WWWW，100px | 100/400 | 92/304 |
| 最终组合像素摘要 | — | ink56261，hash `bff4b77b` |

`musicPass:false`是诊断误判：实际字体advance为67.1/42.2，但原生引擎返回整数67/42，`Math.abs(42 - 42.2)`又略大于0.2。v7统一使用每项0.5px加浮点epsilon的容差，并拒绝非有限值、错误长度和60/60回退；两种字体来源和真实TTF未改变。

正常读谱采用同一自有域名来源，App全局注册后才创建Canvas，每个新Canvas验证Bravura字宽后才排版。回调失败、10秒无回调或字体未生效均保留错误与重试；不使用下载接口、不修改合法域名配置，也不切换绘制方式。内嵌Data URL和本地文件/内存URL恢复代码已移除；首次字体加载需联网，不承诺持久离线缓存。

本地测试覆盖两种谱式的真实Canvas绘制、首次加载时序、全局复用、失败与超时重试、整数舍入和缺字拒绝。浏览器字体请求由测试返回仓库中的同一TTF，以免外网影响回归。随后用户已确认正常读谱可用；临时诊断随之删除，正常字体回归测试继续保留。
