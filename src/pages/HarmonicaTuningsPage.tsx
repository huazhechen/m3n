import tuningImages from 'virtual:m3n-harmonica-tuning-svg'
import { TopNav } from '../components/TopNav'
import { HARMONICA_TUNINGS, HARMONICA_DIFFICULTY, harmonicaDifficultyBand } from '../lib/harmonica-diagram'
import { HARMONICA_KEYS, HARMONICA_TUNING_NAMES, pitchLabel, type HarmonicaTuning } from '../lib/harmonica-scales'
import { evaluateHarmonicaTuning } from '../lib/harmonica-tuning-evaluation'
import '../styles/harmonica-tunings.css'

const results = HARMONICA_TUNINGS.map(evaluateHarmonicaTuning)
const [standard, c6, diminished, fullBlowDraw, max, periodic] = results
const score = (value: number) => value.toFixed(1)
const fMajor = standard.keys[5]!
const [straight, turns, mixed] = fMajor.families.map(family => family.score.toFixed(2))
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
        <h1>从“五调不适”到十二调都好吹——半音阶口琴调音的终极答案</h1>
        <p>我用一套旋律难度评分方法，比较了四种常见调音在各自完整音域内的表现。结果印证了龙登杰提出的“五调不适”，也让我找到了两种新方案：MAX和ATON调音。</p>
      </header>

      <h2 id="common-tunings">第一章　常见调音分析</h2>
      <section id="comparison">
        <h3>1　标准调音的“五调不适”问题</h3>
        <Tradeoffs advantage="普及度最高，四孔一组，按八度规律重复。降号调整体表现出色，和弦演奏能力强。"
          drawback="“五调不适”问题严重，C 音重复过多，浪费了宝贵的音位资源。" />
        <KeyRatings result={standard} />
        <TuningDiagram result={standard} />
      </section>

      <section id="c6">
        <h3>2　C6 巧用重复音，十二调都更省力，但“五调不适”仍在</h3>
        <Tradeoffs advantage="把第 4、8 孔重复的吹音 C 改为 A，按键后就能吹出 B♭。遇到 A 和 B♭，可以顺着前后的气向选择吹或吸。"
          drawback="普及度不及标准调音，对 G、A、B、D、E 五个大调的改善有限。" />
        <KeyRatings result={c6} />
        <TuningDiagram result={c6} />
      </section>

      <section id="diminished">
        <h3>3　减音阶让十二调更均衡，但改善有限</h3>
        <Tradeoffs advantage="指法向右平移一孔就升高小三度，三种把位就能吹遍十二调。各调之间的难度差距也更小。"
          drawback="普及度极低，从标准调音转过来得重新熟悉吹吸和按键指法。好吹的调从五个减至四个，仍有四个调难吹。" />
        <KeyRatings result={diminished} />
        <TuningDiagram result={diminished} />
      </section>

      <section id="full-blow-draw">
        <h3>4　全吹吸以音域和指法的规整性为代价，解决“五调不适”</h3>
        <Tradeoffs advantage={`同音有更多吹吸选择，十二调平均难度从标准调音的 ${score(standard.score)} 分降至 ${score(fullBlowDraw.score)} 分。原来的五个难调中，四个变得好吹，B 大调也进入能吹档。`}
          drawback="普及度极低，音域缩至 E4–B♭6。每个八度由四孔改为五孔，每组第三孔吹气时按键升全音，打破了按键升半音的规律。" />
        <KeyRatings result={fullBlowDraw} />
        <TuningDiagram result={fullBlowDraw} />
      </section>

      <h2 id="new-tunings">第二章　终极答案？</h2>
      <section id="max">
        <h3>5　MAX 换个吹吸方向，能省多少力？</h3>
        <p>全吹吸解决了“五调不适”，却缩小了音域。要保住标准琴的三个八度，又想少换几次气向，可以从 C6 的第二孔入手。</p>
        <p><strong>MAX 把 C6 每组第二孔的吹吸互换。</strong>第 2、6、10 孔原来吹 E、吸 F，现在吹 F、吸 E。按键音也跟着对调，其余孔不变。</p>
        <p>拿 G 大调里最容易卡住的一段 D–E–F♯–G–A 来试。两种调音走的都是第 1、2、2、3、4 孔，都只在 F♯ 按键。</p>
        <div className="tuning-formula">C6　 吸 → 吹 → 吸 → 吹 → 吹<br />MAX　吸 → 吸 → 吹 → 吹 → 吹</div>
        <p>换向从三次减到一次。前两个音连吸，后面三个音连吹，整句只在 E 和 F♯ 之间换一次气向。</p>
        <Tradeoffs advantage="保留 C4–D7 的完整音域，G 变得好吹，D、A、E、B 都进入能吹档。"
          drawback="和声能力大幅下降，原来的连孔指法无法再奏出 C 大三和弦、D 小三和弦和 C6 和弦。" />
        <KeyRatings result={max} />
        <TuningDiagram result={max} />
      </section>

      <section id="periodic">
        <h3>6　ATON 怎样让十二个调都好吹？</h3>
        <p>MAX 还沿用了 C6 的大部分指法。再往前走一步，保留四孔一个八度、按键升半音的规律，把每孔的吹吸音重新排列，旋律还能吹得多轻松？</p>
        <p>我用同一套评分方法比较了 496,440 种覆盖 C4–D♭7 的四孔循环排列，均分最低的方案取名 <strong>ATON</strong>，取自 Atonality 的前四个字母。</p>
        <p><strong>先看第一组四孔。</strong>松开按键，从左往右读，吹、吸两行各有一次跨越六个半音的跳进，其余相邻两孔都相隔一个全音。</p>
        <div className="tuning-formula">吹　C4 → G♭4 → A♭4 → B♭4　（6、2、2 个半音）<br />吸　D4 → E4 → G♭4 → C5　（2、2、6 个半音）</div>
        <p>把两行合起来看，每孔的吹吸音恰好相隔一个全音。第 1、4 孔吸音较高，第 2、3 孔吹音较高。整组向右移四孔，所有音升高一个八度。</p>
        <p><strong>两行在 G♭ 和 C 处接上了。</strong>第 2 孔吹和第 3 孔吸都是 G♭，第 4 孔吸和下一组第 1 孔吹都是 C。按键后又多了 G 和 D♭ 两个替代音。遇到这些音，就能顺着前后音选择连吹或连吸。</p>
        <Tradeoffs advantage="十二个大调全部好吹，最容易和最难的调只差 2.6 分。"
          drawback="设计只考虑单音旋律，放弃了对和声的兼顾，改造和学习成本都很高。" />
        <KeyRatings result={periodic} />
        <TuningDiagram result={periodic} />
      </section>

      <section id="summary">
        <h2>兼顾和声选 C6，主吹旋律选 MAX 或 ATON</h2>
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
      </section>

      <section id="model">
        <h2>附录　旋律难度评分方法</h2>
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

      <section id="references">
        <h3>参考资料</h3>
        <p>龙登杰《论半音阶口琴的调性选择——五调不适》，《华夏口琴》第六期。</p>
        <p>Anonymous《口琴减音阶调音考——“无调不适”》，知乎。</p>
      </section>
    </article>
  </main>
}
