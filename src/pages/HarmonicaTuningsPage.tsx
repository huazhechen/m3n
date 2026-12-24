import tuningImages from 'virtual:m3n-harmonica-tuning-svg'
import { TopNav } from '../components/TopNav'
import { HARMONICA_TUNINGS } from '../lib/harmonica-diagram'
import { HARMONICA_KEYS, HARMONICA_TUNING_NAMES, actionLabel, harmonicaLayout, optimizeHarmonicaPhrase, pitchLabel, scalePitchLabel, type HarmonicaTuning } from '../lib/harmonica-scales'
import { evaluateC6Swaps, evaluateHarmonicaLayout, evaluateHarmonicaTuning, HARMONICA_BENCHMARK_RANGE, HARMONICA_PATTERN_FAMILIES, type HarmonicaPatternFamily } from '../lib/harmonica-tuning-evaluation'
import '../styles/harmonica-tunings.css'

const results = HARMONICA_TUNINGS.map(evaluateHarmonicaTuning)
const [standard, c6, diminished, fullBlowDraw, max, folded] = results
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

const complete = results.filter(result => result.range.pitches === 39).map(({ tuning }) =>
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
      <thead><tr><th scope="col">方案</th><th scope="col">互换孔号</th><th scope="col">E4–B♭6</th><th scope="col">C4–D7</th></tr></thead>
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
        <p><strong>摘要　</strong>同一段旋律在不同调音上需要不同的移孔、吹吸和按键动作。本文以五音短句为单位，建立考虑连续换向与同音异位的最小动作代价模型，在十二个大调的 479 组样本上比较六种调音。相较标准调音，C6 的十二调平均难度由 64.8 降至 60.2，减音阶的调间极差由 52.8 缩至 27.4，全吹吸的二度难度由 67.2 降至 36.6。三项对照从局部指法、调间分布与音域取舍三个方面检验模型。基于此提出 MAX 调音，仅互换 C6 第 2、6、10 孔的吹吸，保留四孔周期。在覆盖 C4–D7 的 647 组样本中，MAX 的平均难度为 48.5，低于 C6 的 63.9。取消学习和改造成本约束后，搜索得到的折返调音进一步降至 26.7。以上结果为模型预测，仍需演奏实验检验。</p>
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
        <p>以标准独奏调音为基准，选取 C6、减音阶、全吹吸作为对照，另评估本文提出的 MAX 和折返调音。六者均在共同半音音域 {low}–{high} 内演奏相同短句，完整音域另行报告。标准、C6 和 MAX 的第 12 孔均为松键吹 C7、吸 B6，按键吹 D♭7、吸 D7。</p>
        <p>在各大调内遍历所有可行起点。半音组取调内音为中心，向两侧各延伸两个半音，共 189 组。二度组连续取五个调内音，共 169 组。三度组每隔一个音级取音，直至取得五音，共 121 组。计数单位为调别与短句的组合。反向演奏保留孔距、切换次数及各段连续换向的长度，故在本模型下正反向等价，只计一次。</p>
        <h3>2.2　动作代价与最优指法</h3>
        <p>用孔号、气向、按键状态描述一次发音。设 d 为相邻两音孔号差的绝对值，b 和 s 分别表示气向与按键状态是否变化，变化取 1，保持取 0。令 r 为截至当前的连续换向次数，同向时归零。单次转换代价定义为</p>
        <div className="tuning-formula">c = 2d² + 2 max(0, d − 1) + 6b + s + 3 min(3, max(0, r − 1))</div>
        <p>平方项体现远距离移孔的定位负担。按键状态不变且此前未连续换向时，相邻孔换向计 8 分，跳过一孔同向计 10 分。连续四次换向的气向代价为 6 + 9 + 12 + 15 = 42 分。由此，连续交替时多移一孔有时反而有利。上述系数表达对动作难度相对次序的假设。</p>
        <p>对短句中每个音列出全部可用音位，以当前音位和连续换向次数为状态。初始发音代价为零，逐音将每个前驱状态的累计代价与本次转换代价相加，保留到达各状态的最小值。末音所有状态中的最小值记作 C*。保留换向历史可以区分到达同一音位后继续演奏的代价。</p>
        <h3>2.3　同音异位的收益</h3>
        <p>较优的替代指法已经通过路径选择降低 C*。为衡量演奏者还剩多少选择，依次固定短句中间三个音之一，改用其他孔位或气向，再优化整句。按键状态单独变化不另算一种备选。同一孔位与气向只取最小代价，将各备选相对 C* 的增量 δₖ 从小到大排列，k 从 1 起计。</p>
        <div className="tuning-formula">Rᵢ = ∑ₖ 2⁻ᵏ max(0, 1 − δₖ / 2)　　R = (R₂ + R₃ + R₄) / 3</div>
        <p>首个等成本备选贡献 0.5，第二个贡献 0.25，增量达到 2 分时贡献为零。灵活度 R 反映近似等价的选择余量。五音短句有四次转换，其调整后每步代价为 max(0, C* − 2R) / 4。</p>
        <h3>2.4　调别评分与比较指标</h3>
        <p>对每调每类音型，令 μ 为调整后每步代价的平均值，T 为难度最高的 10% 短句的平均值，样本数向上取整。分项分数 F 同时反映通常负担与局部难点。为突出顺阶旋律，三类音型按 1∶8∶1 加权。</p>
        <div className="tuning-formula">F = 10 × (0.7μ + 0.3T)　　D = 0.1F<sub>半音</sub> + 0.8F<sub>二度</sub> + 0.1F<sub>三度</sub></div>
        <p>以十二个大调的 D 等权平均为主要指标，以最大值和极差分别衡量最难调的负担与调间差异。难度越低，模型预测的动作负担越小。分数无固定上限。灵活度按相同的音型和调别权重取均值，以百分数表示。计算使用未舍入值。</p>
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
        <p>标准调音的最易调为 C 大调，最难调为 {HARMONICA_KEYS[standard.worstKey.key]} 大调，极差为 {score(standard.worstKey.score - bestKey(standard).score)} 分。D、E、A、B 大调均超过 92 分。十二调均值会掩盖这四个调的集中困难，故后文同时报告最难调分数。</p>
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
        <p>A4 改用第 4 孔松键吹后，G4 到 A4 可保持吹气，整句原始代价从 33 降至 27。十二调逐一比较，C6 的难度均低于标准调音，三度均分由 63.0 降至 54.0。与此同时，整体灵活度从 5.3% 略降至 5.1%。这说明降低最优路径代价与增加近似等价指法是两种可以分离的效应。</p>
        <TuningDiagram result={c6} />
        <h3>3.3　减音阶对调间分布的检验</h3>
        <p>减音阶调音每移一孔升高三个半音。若忽略音域边界，相距小三度的调可通过平移孔位复用指法。计算中，D♭、E、G、B♭ 四调集中在 39.4 分附近，其余八调集中在 67 分附近。极差缩至 {score(diminished.worstKey.score - bestKey(diminished).score)} 分。最易调与标准调音仅相差约一分，主要收益来自降低困难调的负担，没有出现明显优于标准调音最易调的特例。</p>
        <TuningDiagram result={diminished} />
        <h3>3.4　全吹吸对指法余量与音域取舍的检验</h3>
        <p>全吹吸用五孔组织一个八度，十二孔只能容纳两个完整周期和两孔。与 C6 相比，连续半音覆盖由 {c6.range.pitches} 个音高减至 {fullBlowDraw.range.pitches} 个，跨八度移调也需改变原有的四孔平移习惯。共同音域内，其灵活度最高，二度分数在四种既有调音中最低，三度却高于标准调音。由此可见，全吹吸在级进旋律上的优势伴随音域收窄和指法周期改变。</p>
        <TuningDiagram result={fullBlowDraw} />
      </section>

      <section id="max" aria-labelledby="tuning-max-heading">
        <h2 id="tuning-max-heading">4　MAX 调音的提出与候选比较</h2>
        <h3>4.1　原型设计与分项表现</h3>
        <p>在 C6 上将第 3、4、7、8、11 孔的吹吸互换，松键和按键同步交换，第 12 孔保持不变。所得早期 MAX 原型前四孔松键吹为 C–E–A–B，吸为 D–F–G–A，第 5–8 孔高一个八度。该设计保持每个孔原有的音高集合，只改变取得这些音所需的气向。</p>
        <p>与 C6 相比，MAX 原型在九个大调中得分较低，C、E♭、F 大调得分较高。二度均分从 62.6 降至 50.9，三度均分从 54.0 升至 75.2。若将三类音型改为等权，C6 与原型的平均难度分别为 54.5 和 54.0，原型的优势明显缩小。</p>
        <h3>4.2　改动量与音域敏感性</h3>
        <p>以相对 C6 互换吹吸的物理孔数衡量改动量。固定末孔，前 11 孔各可保持或互换，共 2¹¹ = 2,048 种配置，含 C6 本身。对所有配置分别计算共同音域和完整音域的结果。后者按相同规则生成 647 组样本，补入共同音域未涉及的首尾孔。表 4 列出代表性结果。</p>
        <DesignComparison />
        <p>仅换第 6、10 孔时，两项指标在两种音域下均低于原型，但全音域均分只低约 0.4 分。再换第 2 孔，可以在三个八度统一互换每组第二孔的 E 与 F，按键时同步互换 F 与 F♯。这一方案在共同音域的十二个调中均优于 C6，完整音域均分降至 48.5。其共同音域三度分数仍高达 73.5。</p>
        <p>在上述 2,048 种配置中，互换第 2、5、7、8、10 孔在两种音域下均取得最低均分和最低最难调分。与第 2、6、10 孔方案相比，它在共同音域的均分仅再降 0.5 分，最难调降低 9.3 分，三度分数却升至 103.2，且各八度的互换位置不再一致。</p>
        <h3>4.3　推荐方案 MAX</h3>
        <p>为保留 C6 的跨八度指法，限定每个四孔组至多改动同一处，末孔例外。允许该处的吹、吸音分别取相对组首 C 高 0–12 个半音的任意音，按键升半音。去重并要求完整覆盖 C4–D7 后，共有 55 种配置。在这组配置中，全音域均分最低的是每组第二孔互换吹吸的方案，本文推荐将其作为 MAX 调音。</p>
        <p>MAX 前两组的松键吹音为 C–F–G–A，吸音为 D–E–A–B。只需将每组第二孔改为松键吹 F、吸 E，按键吹 G♭、吸 F，其余各孔保留 C6。以 D5–E5–F♯5–G5–A5 为例，C6 的最优气向为吸、吹、吸、吹、吹。MAX 将其改为吸、吸、吹、吹、吹，移孔和按键次数相同，原始动作代价由 35 降至 14。</p>
        <TuningDiagram result={max} />
        <p>放宽改动限制后，另枚举四孔模板中吹、吸两行各自严格递增的方案。两行均从 0–12 个半音中取四个音，仍按八度重复并保留标准末孔。1,540 种满足音域条件的配置中，全音域均分最低者为吹 D–E–B♭–C、吸 C–G♭–A♭–B♭，得分 37.6。它需要改变 C6 前 11 孔的指法。选择 MAX 的依据是较少的改动和可重复的规则。</p>
        <h3>4.4　不计学习与改造成本的理论候选</h3>
        <p>进一步只保留 12 孔、48 个音位和 C4–D7 连续覆盖三个条件，以完整音域的十二调均分为目标。允许任意两音位交换，或将重复音位改配给其他音高。采用模拟退火从周期布局和反向排列的双排半音列出发搜索，用同一评分函数复算候选。所得最低均分为 26.7，最难调为 27.6。</p>
        <p>图 6 给出其中一套折返调音。从第 1 孔到第 11 孔，松键吹音由 C4 起逐孔升全音，按键再升半音。松键吸音由 D7 起逐孔降全音，按键再降半音。第 12 孔松键吹 D♭6、吸 E5，按键吹 B5、吸 E♭5。音阶上行时可沿吹音向右移动，再沿吸音向左返回。两个音区在中段重叠，为转换气向提供多处选择。</p>
        <div className="tuning-table-scroll" role="region" aria-label="完整音域性能比较">
          <table>
            <caption>表 5　相同音域与音高覆盖下的旋律难度（C4–D7，647 组样本）</caption>
            <thead><tr><th scope="col">调音</th><th scope="col">均分</th><th scope="col">最难调</th>
              {HARMONICA_PATTERN_FAMILIES.map(family => <th key={family} scope="col">{familyNames[family]}</th>)}</tr></thead>
            <tbody>{complete.map(result => <tr key={result.tuning}>
              <th scope="row">{HARMONICA_TUNING_NAMES[result.tuning]}</th>
              <td>{score(result.score)}</td><td>{score(result.worstKey.score)}</td>
              {HARMONICA_PATTERN_FAMILIES.map(family => <td key={family}>{score(familyAverage(result, family))}</td>)}
            </tr>)}</tbody>
          </table>
        </div>
        <TuningDiagram result={folded} />
        <p>固定其余 46 个音位，穷举第 12 孔两个松键音的 39² = 1,521 种组合，图 6 的配置与另一配置并列最低。该最优性仅适用于这一子集。图中圆心沿用六种调音的共同音域，因此为 26.6。全音域内，折返调音的二度分数为 20.5，三度为 83.5。按键方向随气向改变，长距离单向用气也可能限制实奏表现。</p>
      </section>

      <section aria-labelledby="tuning-validation-heading">
        <h2 id="tuning-validation-heading">5　讨论与局限</h2>
        <p>三个对照分别再现了替代指法打断换向、小三度平移产生相近调别分数、音位重复增加级进选择的现象。这些结果支持模型对调音结构的解释能力。由于对照与候选采用同一代价函数，结构上的一致性不能独立证明分数能预测演奏者的错音率或速度。</p>
        <p>短句只涵盖连续半音、二度和三度，未模拟长句中的气息容量、速度、发音方式与大跳。对称代价还会忽略上下行差异。孔数只能近似表示改动量，学习一条周期规则与记忆多个例外可能耗时不同。在同一批音型上筛选和评价候选，也可能高估其在新旋律上的优势。</p>
        <p>后续可采用演奏者内交叉试验，平衡调音顺序与熟悉时间，在相同琴体和多个速度下分别测试上下行。以错音率和最高稳定速度为主要指标，记录起音偏差及主观负担。在部分演奏者与音型上估计系数，再用独立留出的演奏者和新音型检验排序，报告配对差异与置信区间。</p>
      </section>

      <section>
        <h2>6　结论</h2>
        <p>本文提出了以短句最优指法和替代指法余量为基础的旋律演奏评价方法。C6、减音阶和全吹吸的比较表明，该方法可以区分局部衔接、调间差异和音域取舍。</p>
        <p>以级进为主且希望沿用 C6 指法时，推荐 MAX。它只改动三孔，在全音域将均分由 63.9 降至 48.5，最难调由 90.1 降至 58.1。若只追求本模型下的最低平均难度，折返调音是本次搜索得到的最佳候选。其全局最优性和真实演奏优势均有待验证。</p>
      </section>
    </article>
  </main>
}
