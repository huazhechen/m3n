# 微信小程序

`npm run build:miniprogram` 将原生工程和共享乐谱代码打包到 `miniprogram/dist/`。在微信开发者工具导入该目录。重新构建会重新生成此目录，源码和工程配置在 `miniprogram/` 下。

工程默认使用测试 AppID。真机预览或发布时，使用实际小程序的 AppID，并在公众平台将 `https://score.cheesefans.com` 加入 request 合法域名。发布前使用对应 AppID 完成保存图片涉及的用户隐私保护指引配置。

小程序首页与微信头像共用 `miniprogram/pages/library/brand-icon.png`。这张 144 × 144 的图片随首页打包；公众平台的头像需单独上传同一张 PNG。

小程序仅有曲库、浏览、音阶、节拍器四个页面，曲库为首页。首次进入曲库显示简短使用提示，关闭状态保存在本地。曲库标题栏的“工具”下拉菜单直接跳转音阶或节拍器。浏览页标题栏的“更多”菜单提供 PNG 导出和保存。

曲库与网页使用同一份线上目录和压缩谱源，首次打开曲目时按需读取谱源。简谱与五线谱复用网页的布局求解，Canvas 测量当前设备的字体后执行动态排版。播放复用演奏编译，使用原生 WebAudio 正弦音色。单曲 PNG 在设备上绘制，可以预览并保存到相册。

构建后可运行 `npm run typecheck:miniprogram` 和 `npm run test:miniprogram`。自动测试覆盖曲库读取、合成谱的两种谱式绘制及播放生命周期。使用开发者工具和真机检查字体、声音、图片预览和相册权限。

微信接口以[官方文档 MCP](https://developers.weixin.qq.com/doc/mcp)为准。
