# 合成功能谱例

这些最小谱例独立于产品曲库，供真实字体双谱式密度、物理尺寸及最终墨迹门禁使用：

- `rhythmic-density.m3n`：八分、十六分和连音组的节奏间距与符杠。
- `lyric-density.m3n`：中文歌词的硬占位与行高。
- `forced-lines-density.m3n`：重复的独立小节和显式换行边界。
- `ending-density.m3n`：反复、第一／第二房子和结尾空间。
- `grand-staff-density.m3n`：双谱表、力度、发夹及歌词。

运行 `python3 tools/run-low-memory.py npm run test:notation-density`，使用生产字体及640px版宽，同时检查两种谱式的高度、行数、物理字号、事件完整性、强制换行及实际墨迹。功能边界发生变化时先确认语义与几何，再更新受影响的门槛；不通过放宽容差隐藏失败。

实际曲目审阅使用 `node tools/compare-notation-density.mjs --scores=<slug>` 或 `--all`，与功能测试分开。
