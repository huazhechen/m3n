import tuningImages from 'virtual:m3n-harmonica-tuning-svg'
import { TopNav } from '../components/TopNav'
import { HARMONICA_TUNINGS } from '../lib/harmonica-diagram'
import { C6_BLOCK, HARMONICA_KEYS, HARMONICA_TUNING_NAMES, MAX_BLOCK, actionLabel, optimizeHarmonicaPhrase, pitchLabel, scalePitchLabel, type HarmonicaTuning } from '../lib/harmonica-scales'
import { evaluateHarmonicaTuning, HARMONICA_BENCHMARK_RANGE, HARMONICA_PATTERN_FAMILIES, type HarmonicaPatternFamily } from '../lib/harmonica-tuning-evaluation'
import '../styles/harmonica-tunings.css'

const results = HARMONICA_TUNINGS.map(evaluateHarmonicaTuning)
const [standard, c6, diminished, fullBlowDraw, max] = results
const familyNames: Record<HarmonicaPatternFamily, string> = {
  chromatic: '半音', steps: '自然音阶二度', thirds: '自然音阶三度',
}
const score = (value: number) => value.toFixed(1)
const flexibility = (value: number) => `${(value * 100).toFixed(1)}%`
const [low, high] = HARMONICA_BENCHMARK_RANGE.map(pitchLabel)
const bestKey = (result: typeof standard) => result.keys.reduce((best, key) => key.score < best.score ? key : best)
const familyAverage = (result: typeof standard, family: HarmonicaPatternFamily) =>
  result.keys.reduce((sum, key) => sum + key.families.find(item => item.family === family)!.score, 0) / result.keys.length
const comparisonPhrase = [64, 66, 67, 69, 71]

function TuningDiagram({ result }: { result: typeof standard }) {
  const name = HARMONICA_TUNING_NAMES[result.tuning]
  return <figure className="tuning-diagram">
    <img src={tuningImages[result.tuning]} width="618" height="720" loading="lazy"
      alt={`${name}调音，十二大调综合分与绝对音高的 48 音位衔接难度`} />
  </figure>
}

function PatternComparison() {
  return <div className="tuning-patterns">
    <div className="tuning-table-scroll" role="region" aria-label="不同音型的难度比较">
      <table>
        <caption>分项难度分，越低越省力</caption>
        <thead><tr><th scope="col">音型</th>{results.map(result => <th key={result.tuning} scope="col">{HARMONICA_TUNING_NAMES[result.tuning]}</th>)}</tr></thead>
        <tbody>{HARMONICA_PATTERN_FAMILIES.map(family => <tr key={family}>
          <th scope="row">{familyNames[family]}</th>
          {results.map(result => <td key={result.tuning}>{score(familyAverage(result, family))}</td>)}
        </tr>)}</tbody>
      </table>
    </div>
  </div>
}

function PhraseRoute({ tuning }: { tuning: HarmonicaTuning }) {
  const route = optimizeHarmonicaPhrase(comparisonPhrase, tuning)
  return <tr>
    <th scope="row">{HARMONICA_TUNING_NAMES[tuning]}</th>
    {route.actions.map((action, index) => <td key={index}>{actionLabel(action)}</td>)}
    <td>{route.total}</td>
  </tr>
}

export function HarmonicaTuningsPage() {
  return <main className="tools-page">
    <TopNav />
    <article className="tunings-article">
      <header className="tunings-intro">
        <h1>半音阶口琴调音</h1>
        <p>一把琴的孔位和吹吸分配，怎样影响级进、三度和临场换指法？用同一组音型比较标准、C6、减音阶、全吹吸和 Max。</p>
      </header>

      <section id="model" aria-labelledby="tuning-model-heading">
        <h2 id="tuning-model-heading">如何衡量近距离音程的演奏难度</h2>
        <p>同一音高可以对应多个孔位、吹吸方向和按键状态。模型在给定音型里搜索整段最省力的指法，计算移孔、换向和按键的代价，再看中间音是否还有能同时接住前后音的备选走法。</p>
        <div className="tuning-formula">单步基础代价 = 2 × 孔距² + 2 × 跳过的孔数 + 6 × 吹吸切换 + 按键切换</div>
        <p>相邻孔换向计 8 分，跨过一个孔保持同向计 10 分。连续换向从第二次起分别加 3、6、9 分，此后每次加 9 分。连续四次换向共计 42 分，另计移孔和按键。备选路线按整句代价比较，相差两分以内才有余量收益，更多可用孔位或气向会继续增加收益。</p>
        <p>各调音演奏相同的绝对音高。测试在共同音域 {low}–{high} 内覆盖十二个大调，每句五音，连续半音占 10%，自然大调中相邻音级的二度占 80%，隔一个音级的三度占 10%。每类难度按全部音型的平均负担占 70%、最难一成的平均负担占 30% 汇总。这个权重强调顺阶演奏，仍需通过实奏校准。</p>
        <p>图上方的五度圈从正上方的 C 大调开始，顺时针显示十二调综合分，圆心是十二调均分。孔位图的 48 个格子按绝对音名标注，每格固定一种吹法，计算与周围半音、全音衔接的平均每步代价。同音异位可呈现不同颜色。孔位图统一用每步 1.5 分的绿色至 9 分的红色。每张图均可通过浏览器的「图片另存为」保存为 SVG。</p>
      </section>

      <section id="comparison" aria-labelledby="tuning-comparison-heading">
        <h2 id="tuning-comparison-heading">五种调音的结果</h2>
        <div className="tuning-table-scroll" role="region" aria-label="五种调音汇总">
          <table>
            <caption>难度越低越省力，灵活度越高表示近最优的备选走法越多</caption>
            <thead><tr><th scope="col">调音</th><th scope="col">平均分</th><th scope="col">最易–最难</th><th scope="col">灵活度</th><th scope="col">全音域</th></tr></thead>
            <tbody>{results.map(result => <tr key={result.tuning}>
              <th scope="row">{HARMONICA_TUNING_NAMES[result.tuning]}</th>
              <td>{score(result.score)}</td><td>{score(bestKey(result).score)}–{score(result.worstKey.score)}</td>
              <td>{flexibility(result.flexibility)}</td><td>{pitchLabel(result.range.low)}–{pitchLabel(result.range.high)}</td>
            </tr>)}</tbody>
          </table>
        </div>
        <PatternComparison />
        <h3>标准调音是基准</h3>
        <TuningDiagram result={standard} />
        <p>标准独奏有四孔重复的音列，原位的吹 C 大三和弦和吸 D 小三和弦在三个八度都可用。同一个 C5 在 B4–C5–D5 中可用 4 孔按键吸，在 E5–C5–G5 中则可用 5 孔松键吹。前者保持吸气，后者保持吹气。基准最难的 {HARMONICA_KEYS[standard.worstKey.key]} 大调为 {score(standard.worstKey.score)} 分。</p>
        <h3>减音阶把难度摊得更均匀</h3>
        <TuningDiagram result={diminished} />
        <p>最易调和最难调相差 {score(diminished.worstKey.score - bestKey(diminished).score)} 分。D♭、E、G、B♭ 四个大调相对容易，其他八调的分数集中在 67 分附近。</p>
        <h3>全吹吸把音域换成了更多走法</h3>
        <TuningDiagram result={fullBlowDraw} />
        <p>五孔周期在十二孔上只排得下两组完整周期和两孔。完整半音音域从 C6 的 {c6.range.pitches} 个音缩到 {fullBlowDraw.range.pitches} 个，八度位置也失去统一的四孔平移。它的二度最省力，指法余量最高，三度则比标准调音费力。</p>
      </section>

      <section id="c6" aria-labelledby="tuning-c6-heading">
        <h2 id="tuning-c6-heading">C6 对照检验</h2>
        <TuningDiagram result={c6} />
        <p>C6 把第 4、8 孔的吹音从 C／D♭ 改为 A／B♭，在低、中音区各增加一组同音走法，并保留连孔的 C 与 Dm 三和弦。标准调音的十二调均分为 {score(standard.score)}，C6 降至 {score(c6.score)}，其中三度从 {score(familyAverage(standard, 'thirds'))} 降至 {score(familyAverage(c6, 'thirds'))}。标准、C6 和 Max 的第 12 孔相同，松键吹 C7、吸 B6，按键吹 C♯7、吸 D7。</p>
        <div className="tuning-table-scroll" role="region" aria-label="C6 级进指法实例">
          <table>
            <caption>G 大调连续二度的原始动作代价</caption>
            <thead><tr><th scope="col">调音</th>{comparisonPhrase.map(pitch => <th key={pitch} scope="col">{scalePitchLabel(pitch, 7)}</th>)}<th scope="col">整句代价</th></tr></thead>
            <tbody><PhraseRoute tuning="standard" /><PhraseRoute tuning="c6" /></tbody>
          </table>
        </div>
        <p>C6 的 A4 可用 4 孔松键吹，G4 到 A4 能沿用吹气，打断了连续换向。这个例子检验了模型是否识别出具体的指法收益，演奏者之间的交叉验证仍待实奏试验。</p>
      </section>

      <section id="max" aria-labelledby="tuning-max-heading">
        <h2 id="tuning-max-heading">Max 调音候选</h2>
        <p>从 C6 出发，对调第 3、4、7、8、11 孔各自的吹吸。第 12 孔沿用标准调音。</p>
        <TuningDiagram result={max} />
        <div className="tuning-table-scroll" role="region" aria-label="C6 和 Max 的四孔音列">
          <table>
            <caption>第 1–4 孔松键音，第 5–8 孔高一个八度</caption>
            <thead><tr><th scope="col">调音</th><th scope="col">吹</th><th scope="col">吸</th></tr></thead>
            <tbody>{([['C6', C6_BLOCK], ['Max', MAX_BLOCK]] as const).map(([name, block]) => <tr key={name}>
              <th scope="row">{name}</th><td>{block.blow.map(pitch => HARMONICA_KEYS[pitch % 12]).join(' · ')}</td>
              <td>{block.draw.map(pitch => HARMONICA_KEYS[pitch % 12]).join(' · ')}</td>
            </tr>)}</tbody>
          </table>
        </div>
        <p>Max 保留 C4–D7 的完整半音音域。相对于 C6，十二调均分降至 {score(max.score)}，最难调降至 {score(max.worstKey.score)}。半音和二度更省力，三度均分上升。</p>
        <p>连孔和声发生改变。吹 C–E–G 变为 C–E–A，吸 D–F–A 的中间插入了 G，原有的三组连孔 C 大三和弦、三组 D 小三和弦和两组 C6 和弦都无法按原位奏出。Max 值得作为保留三八度和重复指法的独奏候选来试奏。依赖原有连孔和声时，C6 有明确优势。</p>
      </section>

      <section aria-labelledby="tuning-validation-heading">
        <h2 id="tuning-validation-heading">下一步实奏验证</h2>
        <p>这些分数来自合成技术音型。用相同结构的琴、随机平衡调音与试奏顺序，在多个速度下分别记录错音、起音偏差、最高稳定速度和主观负担。权重在一组演奏者与音型上校准，再对留出的演奏者和音型检验，报告分项结果和不确定性。</p>
      </section>
    </article>
  </main>
}
