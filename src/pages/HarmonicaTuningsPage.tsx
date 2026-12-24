import tuningImages from 'virtual:m3n-harmonica-tuning-svg'
import { TopNav } from '../components/TopNav'
import { HARMONICA_TUNINGS } from '../lib/harmonica-diagram'
import { HARMONICA_KEYS, HARMONICA_TUNING_NAMES, actionLabel, harmonicaLayout, optimizeHarmonicaPhrase, pitchLabel, scalePitchLabel, type HarmonicaTuning } from '../lib/harmonica-scales'
import { evaluateC6Swaps, evaluateHarmonicaLayout, evaluateHarmonicaTuning, HARMONICA_BENCHMARK_RANGE, HARMONICA_DESIGN_RANGE, HARMONICA_PATTERN_FAMILIES, type HarmonicaPatternFamily } from '../lib/harmonica-tuning-evaluation'
import '../styles/harmonica-tunings.css'

const results = HARMONICA_TUNINGS.map(evaluateHarmonicaTuning)
const [standard, c6, diminished, fullBlowDraw, max, periodic] = results
const familyNames: Record<HarmonicaPatternFamily, string> = {
  chromatic: '连续半音', thirds: '连续三度', turns: '折返二度', steps: '单向二度',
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
    <figcaption>图 {results.indexOf(result) + 1}　{name}调音的调别难度与音位衔接代价</figcaption>
  </figure>
}

function PatternComparison() {
  return <div className="tuning-patterns">
    <div className="tuning-table-scroll" role="region" aria-label="不同音型的难度比较">
      <table>
        <caption>表 2　各类音型的十二调平均难度</caption>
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

const complete = results.filter(result => result.range.low <= HARMONICA_DESIGN_RANGE[0] && result.range.high >= HARMONICA_DESIGN_RANGE[1]).map(({ tuning }) =>
  ({ tuning, ...evaluateHarmonicaLayout(harmonicaLayout(tuning), true) }))

const designs = [
  { name: 'C6', holes: [] },
  { name: 'MAX 原型', holes: [3, 4, 7, 8, 11] },
  { name: '两孔方案', holes: [6, 10] },
  { name: 'MAX 推荐版', holes: [2, 6, 10] },
  { name: '五孔方案', holes: [2, 5, 7, 8, 10] },
].map(design => ({ ...design, common: evaluateC6Swaps(design.holes), full: evaluateC6Swaps(design.holes, true) }))

function DesignComparison() {
  return <div className="tuning-table-scroll" role="region" aria-label="吹吸互换方案">
    <table>
      <caption>表 4　C6 吹吸互换方案的难度。两种音域均列出十二调均分与最难调分</caption>
      <thead><tr><th scope="col">方案</th><th scope="col">互换孔号</th><th scope="col">E4–B♭6</th><th scope="col">C4–D♭7</th></tr></thead>
      <tbody>{designs.map(({ name, holes, common, full }) => <tr key={name}>
        <th scope="row">{name}</th><td>{holes.join('、') || '无'}</td>
        {[common, full].map((result, index) => <td key={index}>{score(result.score)} / {score(result.worstKey.score)}</td>)}
      </tr>)}</tbody>
    </table>
  </div>
}

export function HarmonicaTuningsPage() {
  return <main className="tools-page">
    <TopNav />
    <article className="tunings-article">
      <header className="tunings-intro">
        <h1>十二孔半音阶口琴的旋律演奏性能评价与 MAX 调音设计</h1>
        <p><strong>摘要　</strong>本文以单音旋律为对象，建立考虑移孔、连续换向、按键及同音异位的最小动作代价模型。针对十二个大调构造 2,102 组半音、级进和三度短句，比较六种调音。相较标准调音，C6 的平均难度由 {score(standard.score)} 降至 {score(c6.score)}，减音阶的调间极差由 50.8 缩至 29.0，全吹吸的单向二度难度由 67.2 降至 37.0。进一步提出 MAX 调音，仅互换 C6 第 2、6、10 孔的吹吸，保留四孔周期。在 C4–D♭7 设计比较音域的 2,648 组样本中，MAX 平均难度为 55.5，低于 C6 的 68.4。另在严格四孔循环约束下得到均分为 40.5 的理论候选。上述预测尚待实奏检验。</p>
        <p><strong>关键词　</strong>半音阶口琴　调音设计　旋律演奏　同音异位　动态规划</p>
      </header>

      <section>
        <h2>1　引言</h2>
        <p>十二孔半音阶口琴的每个孔有吹、吸两种气向和松键、按键两种状态，共有 48 个音位。若将部分音位分配给相同音高，演奏者就可能根据前后音选择不同指法。例如在标准调音上，B4–C5–D5 中的 C5 可用第 4 孔按键吸，使三音连续吸奏。E5–C5–G5 中的 C5 则可用第 5 孔松键吹，使三音连续吹奏。仅统计重复音的数量，无法区分这些选择在具体旋律中的价值。</p>
        <p>本文研究两个问题。第一，在绝对音高和音型相同的条件下，如何量化调音对单音旋律演奏的影响？第二，在保留 C6 音域的条件下，能否用较少的孔位改动降低平均难度和最难调难度？本文只研究单音旋律，和弦能力不参与评价、候选筛选或排序。</p>
      </section>

      <section id="model" aria-labelledby="tuning-model-heading">
        <h2 id="tuning-model-heading">2　材料与方法</h2>
        <h3>2.1　音域控制与音型构造</h3>
        <p>以标准独奏调音为基准，选取 C6、减音阶、全吹吸作为对照，另评估本文提出的 MAX 和四孔循环候选。六者均在共同半音音域 {low}–{high} 内演奏相同短句，完整音域另行报告。标准、C6 和 MAX 的第 12 孔均为松键吹 C7、吸 B6，按键吹 D♭7、吸 D7。</p>
        <p>半音阶以绝对音高取样。从音域下限开始，每次上移一个半音，连续取五音。共同音域有 31 个音高，共 27 个等权窗口，每套调音只计算一次，十二调共用同一分数。二度与三度按各调音级取样。二度组每步可上行或下行一个音级，五音共四步，覆盖全部 16 种方向组合。合并逆序后有 169 组单向级进、1,737 组含一次或多次折返的级进。三度组按音级偏移 0、2、4 取三个音，共 169 组，模拟三和弦的逐音分解，只计算两次旋律衔接。</p>
        <h3>2.2　动作代价与最优指法</h3>
        <p>用孔号、气向、按键状态描述一次发音。设 d 为相邻两音孔号差的绝对值，b 和 s 分别表示气向与按键状态是否变化，变化取 1，保持取 0。令 r 为截至当前的连续换向次数，同向时归零。单次转换代价定义为</p>
        <div className="tuning-formula">c = 2d² + 2 max(0, d − 1) + 6b + s + 3 min(3, max(0, r − 1))</div>
        <p>平方项体现远距离移孔的定位负担。按键状态不变且此前未连续换向时，相邻孔换向计 8 分，跳过一孔同向计 10 分。连续四次换向的气向代价为 6 + 9 + 12 + 15 = 42 分。由此，连续交替时多移一孔有时反而有利。上述系数表达对动作难度相对次序的假设。</p>
        <p>对短句中每个音列出全部可用音位，以当前音位和连续换向次数为状态。初始发音代价为零，逐音将每个前驱状态的累计代价与本次转换代价相加，保留到达各状态的最小值。末音所有状态中的最小值记作 C*。保留换向历史可以区分到达同一音位后继续演奏的代价。</p>
        <h3>2.3　同音异位的收益</h3>
        <p>较优的替代指法已经通过路径选择降低 C*。为衡量演奏者还剩多少选择，依次固定短句的每个内部音，改用其他孔位或气向，再优化整句。按键状态单独变化不另算一种备选。同一孔位与气向只取最小代价，将各备选相对 C* 的增量 δₖ 从小到大排列，k 从 1 起计。</p>
        <div className="tuning-formula">Rᵢ = ∑ₖ 2⁻ᵏ max(0, 1 − δₖ / 2)　　R = ∑ᵢ Rᵢ / (n − 2)</div>
        <p>首个等成本备选贡献 0.5，第二个贡献 0.25，增量达到 2 分时贡献为零。灵活度 R 反映近似等价的选择余量。对 n 音短句，i 取 2 至 n − 1，调整后每步代价为 max(0, C* − 2R) / (n − 1)。</p>
        <h3>2.4　调别评分与比较指标</h3>
        <p>四类音型独立统计。连续半音、连续三度、折返二度、单向二度的权重分别为 1、5、10、16。对有调性背景的短句，设音级系数 a，1、5、6 级取 1.2，2、3、4、7 级取 1，调外音取 0.5。系数只影响短句的统计权重。当前二度与三度均取调内音，连续半音保持跨调等权，因此调外音系数只在含变化音的调性短句中生效。</p>
        <div className="tuning-formula">短句权重 w = (a₁ + … + aₙ) / n　　组内占比 p = w / ∑w</div>
        <p>单向二度、折返二度和三度分别归一化。例如 1–2–3–2–1 的权重为 1.08，1–3–5 约为 1.13。对每类音型，令 μ 为每步代价的加权均值，T 为从最难短句起累计至总权重 10% 的加权均值，边界样本只取所需份额。</p>
        <div className="tuning-formula">F = 10 × (0.7μ + 0.3T)　　D = (F<sub>半音</sub> + 5F<sub>三度</sub> + 10F<sub>折返</sub> + 16F<sub>单向</sub>) / 32</div>
        <p>同一调音的调间分差仅由二度和三度决定。以十二个大调的 D 等权平均为主要指标，以最大值和极差分别衡量最难调的负担与调间差异。难度越低，模型预测的动作负担越小。分数无固定上限。灵活度按相同的音型和调别权重取均值，以百分数表示。计算使用未舍入值。</p>
      </section>

      <section id="comparison" aria-labelledby="tuning-comparison-heading">
        <h2 id="tuning-comparison-heading">3　比较结果与模型检验</h2>
        <div className="tuning-table-scroll" role="region" aria-label="六种调音汇总">
          <table>
            <caption>表 1　共同音域内的难度与灵活度，以及各琴的完整音域</caption>
            <thead><tr><th scope="col">调音</th><th scope="col">平均分</th><th scope="col">最易–最难</th><th scope="col">灵活度</th><th scope="col">全音域</th></tr></thead>
            <tbody>{results.map(result => <tr key={result.tuning}>
              <th scope="row">{HARMONICA_TUNING_NAMES[result.tuning]}</th>
              <td>{score(result.score)}</td><td>{score(bestKey(result).score)}–{score(result.worstKey.score)}</td>
              <td>{flexibility(result.flexibility)}</td><td>{pitchLabel(result.range.low)}–{pitchLabel(result.range.high)}</td>
            </tr>)}</tbody>
          </table>
        </div>
        <PatternComparison />
        <h3>3.1　标准调音的调间差异</h3>
        <p>标准调音的最易调为 {HARMONICA_KEYS[bestKey(standard).key]} 大调，最难调为 {HARMONICA_KEYS[standard.worstKey.key]} 大调，极差为 {score(standard.worstKey.score - bestKey(standard).score)} 分。D、E、A、B 大调均超过 95 分。十二调均值会掩盖这四个调的集中困难，故后文同时报告最难调分数。</p>
        <p>图 1–6 的五度圈给出各调 D，圆心为十二调均分。下方按绝对音高标注 48 个音位。固定中间音位，前后各取相距半音或全音的可奏音，允许折返，合并反向等价组合。对每组三音求最小每步代价，再取均值。共同音域内仅使用区间内的邻音，区间外按本琴音域取样。绿色至红色对应每步 1.5 至 9 分。该局部指标用于解释指法，不参加 D 的汇总。</p>
        <TuningDiagram result={standard} />
        <h3 id="c6">3.2　C6 对局部替代指法的检验</h3>
        <p>C6 仅将标准调音第 4、8 孔的吹音从 C／D♭ 改为 A／B♭。若新增的吹奏位置能够打断连续换向，涉及这些音的部分短句应当更易衔接。表 3 给出一例。</p>
        <div className="tuning-table-scroll" role="region" aria-label="C6 级进指法实例">
          <table>
            <caption>表 3　G 大调级进的最优指法与原始代价</caption>
            <thead><tr><th scope="col">调音</th>{comparisonPhrase.map(pitch => <th key={pitch} scope="col">{scalePitchLabel(pitch, 7)}</th>)}<th scope="col">整句代价</th></tr></thead>
            <tbody><PhraseRoute tuning="standard" /><PhraseRoute tuning="c6" /></tbody>
          </table>
        </div>
        <p>A4 改用第 4 孔松键吹后，G4 到 A4 可保持吹气，整句原始代价从 33 降至 27。十二调逐一比较，C6 的难度均低于标准调音，三度均分由 66.5 降至 58.1。与此同时，整体灵活度从 {flexibility(standard.flexibility)} 略降至 {flexibility(c6.flexibility)}。这说明降低最优路径代价与增加近似等价指法是两种可以分离的效应。</p>
        <TuningDiagram result={c6} />
        <h3>3.3　减音阶对调间分布的检验</h3>
        <p>减音阶调音每移一孔升高三个半音。若忽略音域边界，相距小三度的调可通过平移孔位复用指法。计算中，D♭、E、G、B♭ 四调在 43.3–45.3 分之间，其余八调在 68.9–72.3 分之间。极差缩至 {score(diminished.worstKey.score - bestKey(diminished).score)} 分。最易调比标准调音低约 3.8 分，最难调低约 25.6 分，收益主要集中在困难调。</p>
        <TuningDiagram result={diminished} />
        <h3>3.4　全吹吸对指法余量与音域取舍的检验</h3>
        <p>全吹吸用五孔组织一个八度，十二孔只能容纳两个完整周期和两孔。与 C6 相比，连续半音覆盖由 {c6.range.pitches} 个音高减至 {fullBlowDraw.range.pitches} 个，跨八度移调也需改变原有的四孔平移习惯。在共同音域内的四种既有调音中，全吹吸的灵活度最高，单向与折返二度分数最低，三度却高于标准调音。由此可见，全吹吸在级进旋律上的优势伴随音域收窄和指法周期改变。</p>
        <TuningDiagram result={fullBlowDraw} />
      </section>

      <section id="max" aria-labelledby="tuning-max-heading">
        <h2 id="tuning-max-heading">4　MAX 调音的提出与候选比较</h2>
        <h3>4.1　原型设计与分项表现</h3>
        <p>在 C6 上将第 3、4、7、8、11 孔的吹吸互换，松键和按键同步交换，第 12 孔保持不变。所得早期 MAX 原型前四孔松键吹为 C–E–A–B，吸为 D–F–G–A，第 5–8 孔高一个八度。该设计保持每个孔原有的音高集合，只改变取得这些音所需的气向。</p>
        <p>与 C6 相比，早期原型在八个大调中得分较低。共同音域内，单向二度均分从 62.9 降至 51.0，折返二度从 73.8 降至 64.1，三度均分从 58.1 升至 74.1。因此本文进一步比较不同互换位置，分别报告级进收益与三度代价。</p>
        <h3>4.2　改动量与音域敏感性</h3>
        <p>以相对 C6 互换吹吸的物理孔数衡量改动量。固定末孔，前 11 孔各可保持或互换，共 2¹¹ = 2,048 种配置，含 C6 本身。对所有配置分别计算共同音域和设计比较音域的结果。后者按相同规则生成 2,648 组样本，补入共同音域未涉及的首尾孔。表 4 列出代表性结果。</p>
        <DesignComparison />
        <p>仅换第 6、10 孔时，共同音域均分低于原型，设计比较音域的均分则比原型高约 0.5 分。再换第 2 孔，可以在三个八度统一互换每组第二孔的 E 与 F，按键时同步互换 F 与 F♯。这一方案在共同音域的十二个调中均优于 C6，设计比较音域的均分降至 55.5。其共同音域三度分数为 77.8。</p>
        <p>表 4 中的五孔方案在共同音域的均分比推荐版低 0.6 分，最难调低 9.8 分，但三度分数升至 89.7，各八度的互换位置也不再一致。</p>
        <h3>4.3　推荐方案 MAX</h3>
        <p>为保留 C6 的跨八度指法，限定每个四孔组至多改动同一处，末孔例外。允许该处的吹、吸音分别取相对组首 C 高 0–12 个半音的任意音，按键升半音。去重并要求完整覆盖 C4–D♭7 后，共有 55 种配置。在这组配置中，设计比较音域的均分最低的是每组第二孔互换吹吸的方案，本文推荐将其作为 MAX 调音。</p>
        <p>MAX 前两组的松键吹音为 C–F–G–A，吸音为 D–E–A–B。只需将每组第二孔改为松键吹 F、吸 E，按键吹 G♭、吸 F，其余各孔保留 C6。以 D5–E5–F♯5–G5–A5 为例，C6 的最优气向为吸、吹、吸、吹、吹。MAX 将其改为吸、吸、吹、吹、吹，移孔和按键次数相同，原始动作代价由 35 降至 14。</p>
        <TuningDiagram result={max} />
        <p>放宽改动限制后，另枚举四孔模板中吹、吸两行各自严格递增的方案。两行均从 0–12 个半音中取四个音，仍按八度重复并保留标准末孔。1,540 种满足音域条件的配置中，设计比较音域的均分最低者为吹 D–E–B♭–C、吸 C–G♭–A♭–B♭，得分 45.8。它需要改变 C6 前 11 孔的指法。选择 MAX 的依据是较少的改动和可重复的规则。</p>
        <h3>4.4　四孔循环与统一升半音约束下的最优解</h3>
        <p>理论设计要求相同气向和按键状态每隔四孔升高一个八度，所有按键均升半音，第 12 孔也遵循这两条规则。目标是使 C4–D♭7 全部 38 个音高连续可奏，并使十二调均分最小。标准、C6 和 MAX 超出该区间的 D7 不参与比较。</p>
        <p>首组的八个松键音分别可取 C4 至 C5 的 13 个音高。每个松键音与按键音覆盖相邻两个半音音高。首组必须覆盖 C4–B4，最高两音 C7、D♭7 又要求首组含 C5、D♭5。因此首组须覆盖 C4–D♭5 的全部 14 个音高。共有 987,840 种满足条件的有序模板。整体互换吹吸不改变动作代价和替代指法余量，限定第一孔吹音不高于吸音后，逐一评估 496,440 种模板。</p>
        <div className="tuning-table-scroll" role="region" aria-label="设计音域性能比较">
          <table>
            <caption>表 5　设计比较音域内的旋律难度（C4–D♭7，2,648 组样本）</caption>
            <thead><tr><th scope="col">调音</th><th scope="col">均分</th><th scope="col">最难调</th>
              {HARMONICA_PATTERN_FAMILIES.map(family => <th key={family} scope="col">{familyNames[family]}</th>)}</tr></thead>
            <tbody>{complete.map(result => <tr key={result.tuning}>
              <th scope="row">{HARMONICA_TUNING_NAMES[result.tuning]}</th>
              <td>{score(result.score)}</td><td>{score(result.worstKey.score)}</td>
              {HARMONICA_PATTERN_FAMILIES.map(family => <td key={family}>{score(familyAverage(result, family))}</td>)}
            </tr>)}</tbody>
          </table>
        </div>
        <TuningDiagram result={periodic} />
        <p>图 6 给出一组最优解。首组松键吹音为 C4、G♭4、A♭4、B♭4，吸音为 D4、E4、G♭4、C5。第 2 孔吹与第 3 孔吸都能奏 G♭4，按键均为 G4。三组指法完全一致，最高音由第 12 孔按键吸奏。此布局在 C4–D♭7 的十二调均分为 40.45，最难调为 42.08。图中圆心按六种调音的共同音域计算，均分为 {score(periodic.score)}。</p>
      </section>

      <section aria-labelledby="tuning-validation-heading">
        <h2 id="tuning-validation-heading">5　讨论与局限</h2>
        <p>三个对照分别再现了替代指法打断换向、小三度平移产生相近调别分数、音位重复增加级进选择的现象。这些结果支持模型对调音结构的解释能力。由于对照与候选采用同一代价函数，结构上的一致性不能独立证明分数能预测演奏者的错音率或速度。</p>
        <p>将音级加成全部取消或加倍，表 5 四种调音的均分排序均保持不变，各均分相对主分析的变化小于 0.1 分。单个调的细微排序则可能变化。这些系数是待检验的建模假设，后续可按曲风统计音级出现频率与乐句落音分布，再用独立样本检验。</p>
        <p>短句只涵盖连续半音、二度和三度，未模拟长句中的气息容量、速度、发音方式与大跳。对称代价还会忽略上下行差异。孔数只能近似表示改动量，学习一条周期规则与记忆多个例外可能耗时不同。在同一批音型上筛选和评价候选，也可能高估其在新旋律上的优势。</p>
        <p>后续可采用演奏者内交叉试验，平衡调音顺序与熟悉时间，在相同琴体和多个速度下分别测试上下行。以错音率和最高稳定速度为主要指标，记录起音偏差及主观负担。在部分演奏者与音型上估计系数，再用独立留出的演奏者和新音型检验排序，报告配对差异与置信区间。</p>
      </section>

      <section>
        <h2>6　结论</h2>
        <p>本文提出了以短句最优指法和替代指法余量为基础的旋律演奏评价方法。C6、减音阶和全吹吸的比较表明，该方法可以区分局部衔接、调间差异和音域取舍。</p>
        <p>以级进为主且希望沿用 C6 指法时，推荐 MAX。它只改动三孔，在 C4–D♭7 将均分由 68.4 降至 55.5，最难调由 94.6 降至 68.4。四孔循环候选的均分进一步降至 40.5，但连续三度难度为 80.4，高于 C6 的 59.3。最优性限于上述模板、音域与评分函数，真实演奏优势仍待试验验证。</p>
      </section>
    </article>
  </main>
}
