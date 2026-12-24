import tuningImages from 'virtual:m3n-harmonica-tuning-svg'
import { TopNav } from '../components/TopNav'
import { HARMONICA_TUNINGS, HARMONICA_DIFFICULTY, harmonicaDifficultyBand } from '../lib/harmonica-diagram'
import { HARMONICA_KEYS, HARMONICA_TUNING_NAMES, pitchLabel, type HarmonicaTuning } from '../lib/harmonica-scales'
import { evaluateHarmonicaTuning, type HarmonicaPatternFamily } from '../lib/harmonica-tuning-evaluation'
import '../styles/harmonica-tunings.css'

const results = HARMONICA_TUNINGS.map(evaluateHarmonicaTuning)
const [standard, c6, diminished, fullBlowDraw, max, periodic] = results
const score = (value: number) => value.toFixed(1)
const fMajor = standard.keys[5]!
const [straight, turns, mixed] = fMajor.families.map(family => family.score.toFixed(2))
const bestKey = (result: typeof standard) => result.keys.reduce((best, key) => key.score < best.score ? key : best)
const familyAverage = (result: typeof standard, family: HarmonicaPatternFamily) =>
  result.keys.reduce((sum, key) => sum + key.families.find(item => item.family === family)!.score, 0) / result.keys.length
const tradeoffs: Record<HarmonicaTuning, string> = {
  standard: '沿用熟悉的指法，调间差异大',
  c6: '兼顾旋律与和弦，难调仍费力',
  diminished: '把位好记，四个调仍难吹',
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
    <img src={tuningImages[result.tuning]} width="618" height="588" loading="lazy"
      alt={`${name}调音，十二大调综合分与绝对音高的 48 音位衔接难度`} />
    <figcaption>图 {results.indexOf(result) + 1}　{name}调音的调别难度与音位衔接代价</figcaption>
  </figure>
}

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
        <p><strong>标准调音的半音阶口琴，真有五个大调特别难吹吗？</strong>针对“五调不适”，C6、减音阶和全吹吸各自解决了什么问题？怎样才能让十二个调都好吹？</p>
        <p>我设计了一套旋律难度评分方法，在每种调音的完整音域内逐调比较，并据此提出两套方案。MAX 保留标准琴的音域，让五个难调全部退出难吹档。<strong>要让十二个调几乎一样好吹，我的终极答案是 ATON。</strong></p>
      </header>

      <section id="comparison">
        <h2>1　标准调音的“五调不适”成立吗？</h2>
        <p><strong>标准调音均分 {score(standard.score)}，难吹的五个大调与龙登杰《论半音阶口琴的调性选择——五调不适》列出的完全一致。</strong>其余七个调中，五个好吹，两个能吹，最省力的是 B♭，得 {score(bestKey(standard).score)} 分。</p>
        <Tradeoffs advantage="普及度最高，四孔一组，按八度规律重复。降号调整体表现出色，和弦演奏能力强。"
          drawback="“五调不适”问题严重，C 音重复过多，浪费了宝贵的音位资源。" />
        <KeyRatings result={standard} />
        <p>龙登杰指出，C、F 可以根据前后音选择吹或吸，打断连续换向。D、A、E、B 大调都缺这两个音，得分均超过 116。G 大调有 C，却缺 F，得分 {score(standard.keys[7]!.score)}。原文举的 D–E–F♯–G–A 就是例子。用标准琴吹这五个音，吸、吹、吸、吹、吸，连续换向四次。</p>
        <TuningDiagram result={standard} />
      </section>

      <section id="c6">
        <h2>2　C6 能改善多少？</h2>
        <p><strong>十二调全部改善，均分从 {score(standard.score)} 降至 {score(c6.score)}，但五个难调一个也没少。</strong>改善最大的是 D♭ 和 A♭，分别降低 10.5 分和 9.1 分。D♭ 从能吹进入好吹档。</p>
        <Tradeoffs advantage="保留完整音域，A 和 B♭ 多了吹奏位置，还能直接吹出 C6 和弦。"
          drawback="G 仍有 79.1 分，D、A、E、B 仍在 110 分左右。" />
        <KeyRatings result={c6} />
        <p>同一句 D–E–F♯–G–A，C6 可以用吹奏的 A 接在 G 后面，连续换向从四次减到三次。松键吹前三孔是 C 大三和弦，加上第 4 孔的 A 就是 C6 和弦。<strong>综合旋律、和声和音域，我认为 C6 是四种常见调音里最好的选择。</strong></p>
        <TuningDiagram result={c6} />
      </section>

      <section id="diminished">
        <h2>3　减音阶真的“无调不适”吗？</h2>
        <p><strong>减音阶避开了标准调音最极端的困难，好吹、能吹、难吹各有四个调。</strong>十二调均分 {score(diminished.score)}，最难调从标准琴的 {score(standard.worstKey.score)} 分降至 {score(diminished.worstKey.score)} 分。这正是我认同《口琴减音阶调音考——“无调不适”》给“无调不适”加引号的原因。</p>
        <Tradeoffs advantage="每平移一孔升高小三度，吹吸和按键规律不变，三种把位覆盖十二调。"
          drawback="标准琴上好吹的 C、E♭、F、A♭ 四个调，换成减音阶都进入了难吹档。" />
        <KeyRatings result={diminished} />
        <p>作者 Anonymous 指出，替代音的分布也很重要。减音阶的 C、E♭、G♭、A 都有吹吸两种选择。按各调包含的替代音数量看，三组把位的差异很清楚。</p>
        <div className="tuning-formula">两个替代音　C → E♭ → G♭ → A<br />三个替代音　D♭ → E → G → B♭<br />两个替代音　D → F → A♭ → B</div>
        <p>有三个替代音的四个调都很省力，得分在 20.5–27.5 分之间。另八个调只有两个替代音，且只隔小三度，集中在音阶的一段。这八个调得分在 58.5–73.7 分之间。<strong>三种把位减轻了记忆负担，演奏难度仍取决于替代音能否用在需要换向的地方。</strong></p>
        <TuningDiagram result={diminished} />
      </section>

      <section id="full-blow-draw">
        <h2>4　全吹吸牺牲音域，换来了什么？</h2>
        <p><strong>全吹吸均分 {score(fullBlowDraw.score)}，九个调好吹，三个调能吹。C 大调仅 {score(bestKey(fullBlowDraw).score)} 分，是六种调音中最低的单调分数。</strong>标准调音上难吹的 D 大调降至 {score(fullBlowDraw.keys[2]!.score)} 分，最难的 B 大调也只有 {score(fullBlowDraw.worstKey.score)} 分。</p>
        <Tradeoffs advantage="同音有更多吹吸选择，连续级进时更容易保持气向。"
          drawback="音域收窄至 E4–B♭6。每五孔一个八度，十二孔排不满三个周期。" />
        <KeyRatings result={fullBlowDraw} />
        <p>同一句 D–E–F♯–G–A，全吹吸可以一口气吸完。单向级进的平均难度从 C6 的 {score(familyAverage(c6, 'steps'))} 分降到 {score(familyAverage(fullBlowDraw, 'steps'))} 分。代价是 48 个音位中有更多位置留给同音，不同音高从 {c6.range.pitches} 个减到 {fullBlowDraw.range.pitches} 个。</p>
        <TuningDiagram result={fullBlowDraw} />
      </section>

      <section id="max">
        <h2>5　保住音域，能否用小改动解决五个难调？</h2>
        <p><strong>MAX 保留 C6 的 C4–D7 音域，均分从 {score(c6.score)} 降至 {score(max.score)}，G 进入好吹档，D、A、E、B 进入能吹档。</strong>它与 C6 的区别集中在每组第二孔，吹吸方向对调，按键音同步交换。</p>
        <Tradeoffs advantage="八个调好吹、四个调能吹，比全吹吸多保留高低两端的八个音。"
          drawback="常用和声能力严重退化，C6 上八处松键连孔和弦指法全部失去。" />
        <KeyRatings result={max} />
        <p>再看龙登杰举的五个音。取 D5–E5–F♯5–G5–A5，C6 和 MAX 经过相同的孔，按键次数也一样。</p>
        <div className="tuning-formula">C6　 吸 → 吹 → 吸 → 吹 → 吹<br />MAX　吸 → 吸 → 吹 → 吹 → 吹</div>
        <p>三次换向变成一次，整句动作代价从 35 降至 14。放到十二调里，D、A、E、B 都降到 50 分左右，G 从 {score(c6.keys[7]!.score)} 分降至 {score(max.keys[7]!.score)} 分。</p>
        <p>和声损失也来自同一处变化。前三孔一起吹，C–E–G 变成 C–F–G。一起吸，D–F–A 变成 D–E–A。原来的 C 大三和弦、D 小三和弦和 C6 和弦都无法照旧连孔奏出。</p>
        <TuningDiagram result={max} />
      </section>

      <section id="periodic">
        <h2>6　只看旋律，理论上限在哪里？</h2>
        <p><strong>ATON 均分 {score(periodic.score)}，十二调全部好吹，最易与最难只差 {score(periodic.worstKey.score - bestKey(periodic).score)} 分。</strong>最易的 G 调 {score(bestKey(periodic).score)} 分，最难的 D♭ 调 {score(periodic.worstKey.score)} 分。对比之下，全吹吸和 MAX 虽然也没有难吹的调，最易和最难的调仍分别相差 {score(fullBlowDraw.worstKey.score - bestKey(fullBlowDraw).score)} 分和 {score(max.worstKey.score - bestKey(max).score)} 分。</p>
        <Tradeoffs advantage="连最难的调也比标准、C6、减音阶和 MAX 各自最容易的调更省力。"
          drawback="设计时只优化单音旋律，放弃对和声的兼顾，改造和学习成本都很高。" />
        <KeyRatings result={periodic} />
        <p>ATON 取自 Atonality 的前四个字母，寓意让十二个调同样好吹。每四孔重复一次，按键统一升半音。第一组吹 C4、G♭4、A♭4、B♭4，吸 D4、E4、G♭4、C5。第 2 孔吹与第 3 孔吸都能奏 G♭，按键后又都能奏 G。</p>
        <p>在 C4–D♭7 的完整音域内，我们评估了 496,440 种四孔循环排列。ATON 的十二调均分最低，是这套评分方法和设计范围内的最优方案。</p>
        <TuningDiagram result={periodic} />
      </section>

      <section id="summary">
        <h2>六种调音，怎么选？</h2>
        <p>“好／能／难”分别列出好吹、能吹、难吹的大调数量。</p>
        <div className="tuning-table-scroll">
          <table className="tuning-summary">
            <thead><tr><th scope="col">调音</th><th scope="col">音域</th><th scope="col">均分</th><th scope="col">好／能／难</th><th scope="col">主要取舍</th></tr></thead>
            <tbody>{results.map(result => <tr key={result.tuning}>
              <th scope="row">{HARMONICA_TUNING_NAMES[result.tuning]}</th>
              <td>{pitchLabel(result.range.low)}–{pitchLabel(result.range.high)}</td>
              <td>{score(result.score)}</td><td>{groupKeys(result).map(group => group.length).join('／')}</td>
              <td>{tradeoffs[result.tuning]}</td>
            </tr>)}</tbody>
          </table>
        </div>
        <p><strong>兼顾和声与旋律，选 C6。主吹旋律且需要 C4–D7，选 MAX。最看重十二调的演奏均衡性，选 ATON。</strong></p>
      </section>

      <section id="model">
        <h2>附录　好不好吹，怎么算？</h2>
        <h3>1　试吹哪些句子？</h3>
        <p>每句五个音，正好能观察四次衔接。用数字表示大调音级，我们只试三种走法。</p>
        <p><strong>单向二度，算四份。</strong>像 1–2–3–4–5，一路向上或一路向下。它最能看出一串音能不能接得顺。</p>
        <p><strong>折返二度，算两份。</strong>像 1–2–3–2–1，走到一半掉头。来回多折几次也算，例如 1–2–1–2–1。</p>
        <p><strong>二度混合三度，算一份。</strong>像 1–2–3–5–4，只有从 3 到 5 这一步跳过了一个音。跳进可以出现在四步中的任何一步，也可以向下跳。</p>
        <p>每种调音都从最低音试到最高音，倒过来动作代价相同的短句只算一次。标准琴从 C4 到 D7，共 9,978 句，全吹吸从 E4 到 B♭6，共 7,626 句。</p>
        <p><strong>音域宽，短句多，会不会吃亏？</strong>每句先算平均每步的代价，再在同一个调、同一类音型里取加权平均。无论有多少句，三类音型始终按 4∶2∶1 合并，十二调等权。多出几百句不会直接加分，但高低音区如果更难衔接，就会拉高均分。</p>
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
        <p><strong>再照顾容易卡住的地方。</strong>每类短句里，全部句子的平均代价占七成，最难那一成的平均代价占三成。按短句的分量凑足一成，最后一句只取所需的部分。合起来乘 10，得到这一类音型的原始分。</p>
        <p><strong>每类原始分先平方，再除以 90。</strong>我们假设，动作已经很密集时，再增加同样的负担会更吃力。原始分从 30 到 60，换算后从 10 到 40。从 60 到 90，换算后则从 40 到 90。</p>
        <p>为什么用 90？移到相邻孔、同时换一次气向并切换按键，代价是 2 + 6 + 1 = 9 点。按上面的倍率换算成 90 分，作为平方前后保持不变的基准。难度可以超过 90 分。</p>
        <p><strong>最后合并三类音型。</strong>标准琴的 F 大调，单向二度 {straight} 分，折返二度 {turns} 分，混合句 {mixed} 分。四份、两份、一份，共七份。</p>
        <div className="tuning-formula">F 大调 ≈（{straight} × 4 + {turns} × 2 + {mixed}）÷ 7 ≈ {score(fMajor.score)} 分</div>
        <p>同样算完十二个调，取平均，就是圆心的分数。下方 48 个格子单看这个音位和前后邻音好不好接。固定中间一格，前后各接一个相差半音或全音的音，求每步平均代价。颜色越绿越顺，越红越费力，格子不重复计入总分。</p>
        <p>平方计分是一项建模假设，还需实奏数据验证。速度、长句换气和个人习惯都会影响手感。</p>
      </section>
    </article>
  </main>
}
