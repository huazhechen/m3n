import tuningImages from 'virtual:m3n-harmonica-tuning-svg'
import { TopNav } from '../components/TopNav'
import { HARMONICA_TUNINGS, HARMONICA_DIFFICULTY, harmonicaDifficultyBand } from '../lib/harmonica-diagram'
import { HARMONICA_KEYS, HARMONICA_TUNING_NAMES, pitchLabel, type HarmonicaTuning } from '../lib/harmonica-scales'
import { evaluateHarmonicaTuning, HARMONICA_BENCHMARK_RANGE, type HarmonicaPatternFamily } from '../lib/harmonica-tuning-evaluation'
import '../styles/harmonica-tunings.css'

const results = HARMONICA_TUNINGS.map(evaluateHarmonicaTuning)
const [standard, c6, diminished, fullBlowDraw, max, periodic] = results
const score = (value: number) => value.toFixed(1)
const [low, high] = HARMONICA_BENCHMARK_RANGE.map(pitchLabel)
const bestKey = (result: typeof standard) => result.keys.reduce((best, key) => key.score < best.score ? key : best)
const familyAverage = (result: typeof standard, family: HarmonicaPatternFamily) =>
  result.keys.reduce((sum, key) => sum + key.families.find(item => item.family === family)!.score, 0) / result.keys.length
const tradeoffs: Record<HarmonicaTuning, string> = {
  standard: '沿用熟悉的指法，调间差异大',
  c6: '兼顾旋律与和弦，难调仍费力',
  diminished: '把位好记，八个调仍难吹',
  'full-blow-draw': '级进顺手，音域较窄',
  max: '保留音域，牺牲常用和声',
  periodic: '十二调都好吹，指法要重学',
}

function Tradeoffs({ advantage, drawback }: { advantage: string; drawback: string }) {
  return <dl className="tuning-tradeoffs">
    <dt>优势</dt><dd>{advantage}</dd>
    <dt>劣势</dt><dd>{drawback}</dd>
  </dl>
}

function TuningDiagram({ result }: { result: typeof standard }) {
  const name = HARMONICA_TUNING_NAMES[result.tuning]
  return <figure className="tuning-diagram">
    <img src={tuningImages[result.tuning]} width="618" height="720" loading="lazy"
      alt={`${name}调音，十二大调综合分与绝对音高的 48 音位衔接难度`} />
    <figcaption>图 {results.indexOf(result) + 1}　{name}调音的调别难度与音位衔接代价</figcaption>
  </figure>
}

const [, medium, hard] = HARMONICA_DIFFICULTY
function groupKeys(result: typeof standard) {
  const groups: string[][] = HARMONICA_DIFFICULTY.map(() => [])
  for (const { key, score } of result.keys) {
    const band = harmonicaDifficultyBand(score)
    groups[band]!.push(HARMONICA_KEYS[key]!)
  }
  return groups
}

function KeyRatings({ result }: { result: typeof standard }) {
  const groups = groupKeys(result)
  return <dl className="tuning-ratings">
    {HARMONICA_DIFFICULTY.map(({ label: level }, index) => {
      const names = groups[index]!
      return <div key={level}>
        <dt>{level}</dt>
        <dd>{names.length === 12 ? '全部十二个大调' : names.join('、') || '无'}</dd>
      </div>
    })}
  </dl>
}

export function HarmonicaTuningsPage() {
  return <main className="tools-page">
    <TopNav />
    <article className="tunings-article">
      <header className="tunings-intro">
        <h1>半音阶口琴调音，有终极答案吗？</h1>
        <p>假如有一把口琴，今晚吹 C 调，明天伴奏临时升半音，换成 D♭ 调，你还敢照原来的速度吹吗？</p>
        <p>为了弄清楚换个调到底会难多少，我设计了一套半音阶口琴的旋律难度评分方法，用同样的 7,626 组五音短句，比较了标准、C6、减音阶和全吹吸四种调音，又用它设计了两套新方案。</p>
        <p><strong>现有调音里，综合考虑旋律、和声和音域，我选 C6。想保住完整音域，又想让旋律更顺，我推荐 MAX。要让十二个调都好吹，我的终极答案是 PURE。</strong></p>
        <p>分数越低越省力。六种调音都在 {low}–{high} 之间比，分数只算单音旋律。每张图的圆心是十二调均分，外圈可以直接找你常吹的调。</p>
        <div className="tuning-formula">绿色 · 好吹　低于 {medium.start} 分<br />黄色 · 能吹　{medium.start} 分起，低于 {hard.start} 分<br />红色 · 难吹　{hard.start} 分及以上</div>
      </header>

      <section id="comparison">
        <h2>标准调音 · {score(standard.score)} 分</h2>
        <Tradeoffs advantage="音域宽，常用和弦顺手，E♭ 和 B♭ 大调尤其好吹。"
          drawback="调与调之间差距大。最难的 E 大调比最容易的 E♭ 大调高出 62.6 分。" />
        <KeyRatings result={standard} />
        <p><strong>我认同“五调不适”的判断。</strong>按这套标准，十二调里恰好有五个落入难吹档。G 大调得 {score(standard.keys[7]!.score)} 分，D、A、E、B 四个调都超过 103 分。五度圈上，G、D、A、E、B 连成一整片红色。</p>
        <p>再看另一边。C 调琴上，最好吹的竟然是 E♭，其次是 B♭。从 E♭ 升半音到 E，难度从 41.4 跳到 104.0。伴奏只挪了半音，吹口琴的人却像换了件乐器。</p>
        <TuningDiagram result={standard} />
      </section>

      <section id="c6">
        <h2>C6 调音 · {score(c6.score)} 分</h2>
        <Tradeoffs advantage="十二调都比标准调音省力，保留完整音域，还能直接吹出 C6 和弦。"
          drawback="D、E、A、B 四个大调仍在 100 分左右，连续吹吸交替的难题还在。" />
        <KeyRatings result={c6} />
        <p><strong>为什么我认为 C6 是目前这四种常见调音里综合表现最好的？</strong>答案藏在一个 A 里。</p>
        <p>标准琴上，从 G4 到 A4 通常要从吹转吸。C6 上，吹完第 3 孔的 G4，可以顺势滑到第 4 孔继续吹 A4。要是下一句更适合吸奏，原来的 A4 也还在。多了这一个选择，G 大调里 E4、F♯4、G4、A4、B4 这五个音的动作代价就从 33 点降到了 27 点。</p>
        <p>把嘴稍微放宽，松键吹前三孔是 C 大三和弦，再多含一孔，刚才那个 A 加进来，正好是 C6 和弦。一个音，既给旋律多留了一种走法，也给和声多添了一种颜色。</p>
        <p>和标准调音相比，A♭ 从 53.9 降到 42.2，进了“好吹”档。G 从 84.8 降到 78.7，虽然有进步，仍在“难吹”档。如果只带一把琴出门，独奏、伴奏都得兼顾，我会带 C6。</p>
        <TuningDiagram result={c6} />
      </section>

      <section id="diminished">
        <h2>减音阶调音 · {score(diminished.score)} 分</h2>
        <Tradeoffs advantage="排列规整，三种基本把位覆盖十二个大调，最难调也比标准琴低了 27 分。"
          drawback="没有特别好吹的调。只有四个调进入好吹档，其余八个都在 73 到 77 分之间。" />
        <KeyRatings result={diminished} />
        <p>学会 C 大调，整套指法向右移一个孔，吹吸和按键都不用变，就到了 E♭。每移一孔升高小三度，十二调刚好分成三组。</p>
        <div className="tuning-formula">第一组　C → E♭ → G♭ → A<br />第二组　D♭ → E → G → B♭<br />第三组　D → F → A♭ → B</div>
        <p><strong>减音阶的核心问题是，把位好记，吹起来却未必轻松。</strong>三组里面，只有第二组的四个调好吹。另两组的八个调全都难吹，中间的“能吹”档反而是空的。最容易的 G 调也要 43.6 分，C6 最容易的 E♭ 调只要 35.6 分。</p>
        <p>所以它的均分略低于 C6，好吹的调却从五个减到四个。和标准琴比，常吹 E 调的人会喜欢它，104.0 分一下降到 43.9 分。常吹 E♭ 的人则刚好相反，从标准琴的 41.4 分升到了 76.2 分。</p>
        <TuningDiagram result={diminished} />
      </section>

      <section id="full-blow-draw">
        <h2>全吹吸调音 · {score(fullBlowDraw.score)} 分</h2>
        <Tradeoffs advantage="同音有更多吹吸选择，七个大调好吹，在四种常见调音中最多。"
          drawback="音域只有 E4–B♭6。五孔一个八度，十二孔排不满三个完整周期。" />
        <KeyRatings result={fullBlowDraw} />
        <p><strong>如果曲子从头到尾都在这把琴的音域里，全吹吸很难让人拒绝。</strong>前一音正在吸，下一音也有吸奏的位置，就能把这口气顺着用下去。一路上行或下行时，标准调音平均要 {score(familyAverage(standard, 'steps'))} 分，全吹吸只要 {score(familyAverage(fullBlowDraw, 'steps'))} 分。</p>
        <p>代价藏在两头。一把十二孔琴只有 48 个音位，给同一个音多留几个位置，能容纳的不同音高就少了。C6 有 {c6.range.pitches} 个，全吹吸只有 {fullBlowDraw.range.pitches} 个。曲子里哪怕只有一个低音 C4，你也得考虑移调或换八度。</p>
        <TuningDiagram result={fullBlowDraw} />
      </section>

      <section id="max">
        <h2>我们的方案 · MAX 调音 · {score(max.score)} 分</h2>
        <Tradeoffs advantage="保留 C4–D7 的完整音域，十二调都比 C6 更顺，难吹的调降到零个。"
          drawback="常用和声能力严重退化，C6 上八处熟悉的连孔和弦指法全部失去。" />
        <KeyRatings result={max} />
        <p><strong>能不能既留住 C6 的高低音，又让最难吹的几个调轻松下来？</strong>这就是我设计 MAX 的出发点。先看同一句 D 大调上行，D5、E5、F♯5、G5、A5。</p>
        <div className="tuning-formula">C6　 吸 → 吹 → 吸 → 吹 → 吹<br />MAX　吸 → 吸 → 吹 → 吹 → 吹</div>
        <p>走过的孔一样，按键次数也一样。C6 要连续换三次气向，MAX 只换一次。整句代价从 35 降到 14。放到整个 D 大调里，难度从 {score(c6.keys[2]!.score)} 降到 {score(max.keys[2]!.score)}。原来最棘手的 D、E、A、B，现在全都进了“能吹”档。G 更是从 78.7 降到了 {score(max.keys[7]!.score)}，直接跨进“好吹”档。</p>
        <p>可一旦把前三孔一起吹响，代价也听得出来。C–E–G 变成了 C–F–G，一起吸时，D–F–A 变成了 D–E–A。C6 上三处 C 大三和弦、三处 D 小三和弦、两处 C6 和弦，原来的松键连孔指法都用不了了。</p>
        <p>所以我会把 MAX 推荐给主吹单音旋律、又经常用到高低两端的演奏者。常用和弦托住旋律，我还是选 C6。</p>
        <TuningDiagram result={max} />
      </section>

      <section id="periodic">
        <h2>终极方案 · PURE 调音 · {score(periodic.score)} 分</h2>
        <Tradeoffs advantage="十二个大调全部好吹，最难调与最易调只差 1.7 分。"
          drawback="设计时完全放弃了对和声的兼顾，改造成本和重新学习指法的成本都很高。" />
        <KeyRatings result={periodic} />
        <p><strong>如果只为旋律设计一把琴，能走多远？</strong>我把这套调音取名为 PURE。它的目标很纯粹，让单音旋律在任何调上都能顺畅地吹下去。</p>
        <p>看这张全绿的五度圈。最容易的 G 调 {score(bestKey(periodic).score)} 分，最难的 G♭ 调也只有 {score(periodic.worstKey.score)} 分。还记得开头那次临时升调吗？从 C 到 D♭，标准琴从 45.7 升到 61.5，PURE 则从 30.2 到 29.4。</p>
        <p>PURE 每四孔重复一次，按键统一升半音。第一组吹 C4、G♭4、A♭4、B♭4，吸 D4、E4、G♭4、C5。第 2 孔吹和第 3 孔吸都能奏 G♭，按下键又都能奏 G。旋律走到这里，吹和吸各有一条路。</p>
        <p>我们按 C4–D♭7 的完整音域比较了 496,440 种四孔循环排列，PURE 的十二调均分最低。<strong>在这套评分方法下，它就是我们给单音旋律的终极答案。</strong></p>
        <TuningDiagram result={periodic} />
      </section>

      <section id="summary">
        <h2>六种调音，怎么选？</h2>
        <p>“好／能／难”分别列出好吹、能吹、难吹的大调数量。</p>
        <div className="tuning-table-scroll">
          <table className="tuning-summary">
            <thead><tr><th scope="col">调音</th><th scope="col">均分</th><th scope="col">好／能／难</th><th scope="col">主要取舍</th></tr></thead>
            <tbody>{results.map(result => <tr key={result.tuning}>
              <th scope="row">{HARMONICA_TUNING_NAMES[result.tuning]}</th>
              <td>{score(result.score)}</td><td>{groupKeys(result).map(group => group.length).join('／')}</td>
              <td>{tradeoffs[result.tuning]}</td>
            </tr>)}</tbody>
          </table>
        </div>
        <p><strong>综合选 C6，主吹旋律又要完整音域选 MAX，追求十二调都顺手选 PURE。</strong>如果你的曲子都在中音区，全吹吸也很有吸引力。想用尽量少的把位移调，减音阶的规律很实用。常吹的调恰好是标准琴的强项，那把熟悉的琴也值得继续用。</p>
      </section>

      <section id="model">
        <h2>附录　好不好吹，怎么算？</h2>
        <p>你可以把评分想成一次试琴。给每把琴同一批短句，每句都找最顺手的吹法。先看平时顺不顺，再听听最容易卡住的几句，最后给每个调打一个分。</p>
        <h3>1　试吹哪些句子？</h3>
        <p>每句五个音，正好能观察四次衔接。用数字表示大调音级，我们只试三种走法。</p>
        <p><strong>单向二度，算四份。</strong>像 1–2–3–4–5，一路向上或一路向下。它最能看出一串音能不能接得顺。</p>
        <p><strong>折返二度，算两份。</strong>像 1–2–3–2–1，走到一半掉头。来回多折几次也算，例如 1–2–1–2–1。</p>
        <p><strong>二度混合三度，算一份。</strong>像 1–2–3–5–4，只有从 3 到 5 这一步跳过了一个音。跳进可以出现在四步中的任何一步，也可以向下跳。</p>
        <p>把每个调、每个能起步的音都试一遍。超出音域的句子舍去，倒过来动作代价一样的只算一次。三类各有 169、1,737、5,720 句，合计 7,626 句。</p>
        <p>混合句花样最多，直接把所有句子放在一起平均，就会让它占去四分之三。我们更看重连续级进，所以先给每类单独评分，再按 4∶2∶1 合起来。这是我们选的侧重点，曲子里频繁出现三度跳进时，分数的参考价值会降低。</p>
        <h3>2　两个音之间，什么动作最费劲？</h3>
        <p>第一个音从零开始。之后每接一个音，就看嘴挪了多远、气向变没变、按键动没动。</p>
        <div className="tuning-formula">移孔　同孔 0 点，相邻孔 2 点，隔一孔 10 点，隔两孔 22 点。<br />吹吸　第一次换向 6 点，连续换向依次计 9、12、15 点。同向接一次就重新算。<br />按键　按下或松开各 1 点，保持不动 0 点。</div>
        <p>例如从第 2 孔吹到第 3 孔吸，移孔 2 点，换向 6 点，加起来 8 点。直接从第 2 孔吹到第 4 孔吹，虽然省了一次换向，却要 10 点。可要是已经连续换了两次气向，下一次光换向就要 12 点。这时多走一个孔，反而可能更省力。</p>
        <h3>3　同一个音有好几种吹法，怎么算？</h3>
        <p>先把整句吹完再比较。举个例子，标准琴上的 C5 可以用第 4 孔吹、第 5 孔吹，也可以用第 4 孔按键吸。选哪一个，既要看从哪里来，也要看接下来去哪儿。</p>
        <p>在 F 大调的 3–4–5–7–6 里，中间的 5 就是 C5。三种走法分别要 28、28、31 点。我们先取最低的 28 点，再给另一条同样省力的路一点奖励。多花 3 点的那条路在这里用处不大，得不到奖励。</p>
        <p>具体做法是看中间三个音，每个音的第一条等价备选记半份，第二条记四分之一份，往后依次减半。比最佳路线多花 1 点，奖励减半，多花 2 点或更多就不奖励。只换按键、孔位和气向都没变，也不多算一条路。</p>
        <p>三个音的奖励取平均，再乘 2 从整句代价里扣掉。上例只有 C5 拿到半份，整句就减去三分之一点。最后除以四次衔接，平均每步约 6.92 点。</p>
        <h3>4　怎样得到五度圈上的分数？</h3>
        <p><strong>先给短句分轻重。</strong>我们稍微看重主音、属音和第六级。1、5、6 每次出现算 1.2 份，2、3、4、7 各算 1 份。五个音取平均，例如 1–2–3–2–1 就是 1.08 份。它会比普通句子多占一点分量，吹法本身的代价不变。</p>
        <p><strong>再照顾容易卡住的地方。</strong>每类短句里，全部句子的平均代价占七成，最难那一成的平均代价占三成。按短句的分量凑足一成，最后一句只取所需的部分。合起来乘 10，方便读数，所以分数可以超过 100。</p>
        <p><strong>最后合并三类音型。</strong>拿标准琴的 F 大调来说，单向二度 37.23 分，折返二度 58.43 分，混合句 54.53 分。四份、两份、一份，一共七份。</p>
        <div className="tuning-formula">F 大调 ≈（37.23 × 4 + 58.43 × 2 + 54.53）÷ 7 ≈ 45.76 分</div>
        <p>同样算完十二个调，取平均，就是圆心的分数。下方 48 个格子单看这个音位和前后邻音好不好接。固定中间一格，前后各接一个相差半音或全音的音，求每步平均代价。颜色越绿越顺，越红越费力，格子不重复计入总分。</p>
        <p>分数是根据动作估算的，分档也只是为了方便选琴。速度、长句换气和个人习惯都会影响手感。最好的办法，还是挑一段自己常卡住的旋律，在感兴趣的调音上试一试。</p>
      </section>
    </article>
  </main>
}
