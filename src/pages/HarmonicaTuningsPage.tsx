import tuningImages from 'virtual:m3n-harmonica-tuning-svg'
import { TopNav } from '../components/TopNav'
import { HARMONICA_TUNINGS } from '../lib/harmonica-diagram'
import { HARMONICA_TUNING_NAMES, pitchLabel, type HarmonicaTuning } from '../lib/harmonica-scales'
import { evaluateHarmonicaTuning, HARMONICA_BENCHMARK_RANGE, HARMONICA_PATTERN_FAMILIES, type HarmonicaPatternFamily } from '../lib/harmonica-tuning-evaluation'
import '../styles/harmonica-tunings.css'

const results = HARMONICA_TUNINGS.map(evaluateHarmonicaTuning)
const [standard, c6, diminished, fullBlowDraw, max, periodic] = results
const familyNames: Record<HarmonicaPatternFamily, string> = {
  steps: '单向二度', turns: '折返二度', mixed: '二度混合三度',
}
const score = (value: number) => value.toFixed(1)
const [low, high] = HARMONICA_BENCHMARK_RANGE.map(pitchLabel)
const bestKey = (result: typeof standard) => result.keys.reduce((best, key) => key.score < best.score ? key : best)
const familyAverage = (result: typeof standard, family: HarmonicaPatternFamily) =>
  result.keys.reduce((sum, key) => sum + key.families.find(item => item.family === family)!.score, 0) / result.keys.length
const tradeoffs: Record<HarmonicaTuning, string> = {
  standard: '沿用熟悉的指法，调间差异大',
  c6: '兼顾旋律与和弦，难调仍费力',
  diminished: '三种把位覆盖十二调，没有特别好吹的调',
  'full-blow-draw': '级进顺手，音域较窄',
  max: '保留音域，牺牲常用和声',
  periodic: '十二调均衡，改琴和重学成本高',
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

function PatternComparison() {
  return <div className="tuning-patterns">
    <div className="tuning-table-scroll" role="region" aria-label="不同音型的难度比较">
      <table>
        <caption>三类音型各自有多难？（十二调均分）</caption>
        <thead><tr><th scope="col">音型</th>{results.map(result => <th key={result.tuning} scope="col">{HARMONICA_TUNING_NAMES[result.tuning]}</th>)}</tr></thead>
        <tbody>{HARMONICA_PATTERN_FAMILIES.map(family => <tr key={family}>
          <th scope="row">{familyNames[family]}</th>
          {results.map(result => <td key={result.tuning}>{score(familyAverage(result, family))}</td>)}
        </tr>)}</tbody>
      </table>
    </div>
  </div>
}

export function HarmonicaTuningsPage() {
  return <main className="tools-page">
    <TopNav />
    <article className="tunings-article">
      <header className="tunings-intro">
        <h1>半音阶口琴调音，有终极答案吗？</h1>
        <p><strong>六种调音同场比拼，MAX 只改三孔，十二调旋律难度都低于 C6。</strong></p>
        <p>我们设计了一套给十二孔半音阶口琴打分的方法。让六种调音在十二个大调里吹同样的 7,626 组短句，看看要移几孔、吹吸要换几次、同一个音还有没有更顺手的吹法。</p>
        <p>MAX 的改法很简单。把 C6 的第 2、6、10 孔吹吸对调，平均难度就从 {score(c6.score)} 降到 {score(max.score)}，音域一音没少。代价呢？试着把前三孔一起吹响，你马上就能听出来。</p>
        <p>下面的分数只衡量单音旋律，越低越好吹。六把琴统一比较 {low}–{high}。看图时，先在五度圈找自己常吹的调，再看下方哪些孔位容易衔接。绿色较易，红色较难。</p>
      </header>

      <section id="comparison">
        <h2>标准调音 · {score(standard.score)} 分</h2>
        <Tradeoffs advantage="音域宽，常用和弦顺手，E♭ 和 B♭ 大调尤其好吹。"
          drawback="很挑调。D、E、A、B 四个大调的难度都超过 103 分。" />
        <p><strong>同一把琴，换个调，像换了一件乐器。</strong>E♭ 大调的平均难度是 {score(standard.keys[3]!.score)} 分。只隔半音的 E 大调，却高达 {score(standard.keys[4]!.score)} 分。</p>
        <p>有趣的是，C 调琴上，C 大调也没排第一。B♭ 大调得 42.6 分，优势尤其体现在来回折返的乐句上。单看折返，B♭ 是 49.4 分，C 是 59.6 分。至于 C 和 F，综合分只差 0.04，几乎打平。</p>
        <p>如果你常吹的曲子恰好落在五度圈的绿色区域，熟悉的指法和现成的和弦就很值得保留。</p>
        <TuningDiagram result={standard} />
      </section>

      <section id="c6">
        <h2>C6 调音 · {score(c6.score)} 分</h2>
        <Tradeoffs advantage="只改两孔就让十二调都更顺，还能直接吹出 C6 和弦。"
          drawback="难调依然费力，D、E、A、B 四个大调仍在 100 分左右。" />
        <p><strong>一个 A，多一种吹法，就能让一句旋律顺起来。</strong>标准调音上，G4 接 A4 通常要从吹转吸。C6 把第 4、8 孔的吹音改成 A，按键吹出 B♭，原来的吸奏位置也还在。</p>
        <p>拿 G 大调的 E4、F♯4、G4、A4、B4 做例子。吹完第 3 孔的 G4，直接移到第 4 孔继续吹 A4，五个音的动作代价就从 33 降到了 27。把这种选择放进十二调，C6 每个调都比标准调音省力。</p>
        <p>它还有个讨人喜欢的地方。松键吹前三孔，仍是 C 大三和弦。再多含一孔，A 加进来，正好是 C6。旋律和和声都想要，我会先试它。</p>
        <TuningDiagram result={c6} />
      </section>

      <section id="diminished">
        <h2>减音阶调音 · {score(diminished.score)} 分</h2>
        <Tradeoffs advantage="排列规整，三种基本把位就能吹遍十二个大调，调间难度也更均衡。"
          drawback="没有特别好吹的调。连最省力的 G 大调也要 43.6 分。" />
        <p>学会 C 大调，把整套指法向右平移一孔，吹吸和按键都不用变，就到了 E♭ 大调。再挪一孔是 G♭，继续挪就是 A。每孔相隔小三度，十二调刚好分成三组。</p>
        <div className="tuning-formula">第一组　C → E♭ → G♭ → A<br />第二组　D♭ → E → G → B♭<br />第三组　D → F → A♭ → B</div>
        <p>习惯了这三套指法，移调就省心多了。这份省下来的记忆和练习时间，旋律难度分数里看不出来。</p>
        <p>好吹的调变少了吗？假如把 50 分当作分界，C6 有 6 个调低于这条线，标准和减音阶各有 4 个。把两张五度圈放在一起看，标准的 C、E♭、F、B♭，换成了减音阶的 D♭、E、G、B♭。<strong>四个易调里，只有 B♭ 留了下来。</strong></p>
        <p>对常吹 E 大调的人，这笔交换很划算，难度直接从 104.0 分降到 43.9 分。可要是你偏爱 E♭ 大调，原本 41.4 分的拿手调，现在却要 76.2 分。<strong>十二调更均衡，自己最常吹的调反而可能难了不少。</strong></p>
        <TuningDiagram result={diminished} />
      </section>

      <section id="full-blow-draw">
        <h2>全吹吸调音 · {score(fullBlowDraw.score)} 分</h2>
        <Tradeoffs advantage="同音有更多吹吸选择，连续上行、下行和折返都省力。"
          drawback="音域只有 E4–B♭6，五孔一组也打破了熟悉的四孔规律。" />
        <p><strong>同一个音能吹也能吸，最有用的时刻是你想一口气接着走。</strong>在前面三种调音和全吹吸之间比较，它的三类音型得分都最低。尤其是一路上行或下行，标准调音要 {score(familyAverage(standard, 'steps'))} 分，全吹吸只要 {score(familyAverage(fullBlowDraw, 'steps'))} 分。</p>
        <p>问题是，一把琴只有 48 个音位。给同音多安排几个位置，留给高低两端的位置就少了。全吹吸从 E4 到 B♭6，只有 {fullBlowDraw.range.pitches} 个不同音高，比 C6 少了 {c6.range.pitches - fullBlowDraw.range.pitches} 个。五孔一个八度，十二孔排完两组还剩两孔，也得换掉原来四孔一组的习惯。</p>
        <p>如果你的曲子都在这个音域里，这笔交换很划算。常用低音 C4 的话，光这一个音就足以改变选择。</p>
        <TuningDiagram result={fullBlowDraw} />
      </section>

      <section id="max">
        <h2>MAX 调音 · {score(max.score)} 分</h2>
        <Tradeoffs advantage="改动 C6 三个孔就能明显减少连续换向，完整音域也保住了。"
          drawback="常用和声能力严重退化，八处熟悉的连孔和弦指法全部失去。" />
        <p><strong>能不能保住 C6 的全部音域，又少换几次气向？</strong>我们试遍了固定末孔后其余 11 孔的 2,048 种吹吸组合。只改三孔时，均分最低的方案刚好很好记。每四孔一组，把第二孔的吹、吸对调，按键音也跟着换。</p>
        <p>试想从 D5 一路上行到 A5，途经 E5、F♯5、G5。孔还是那些孔，按键次数也没变，气息却完全不同。</p>
        <div className="tuning-formula">C6　 吸 → 吹 → 吸 → 吹 → 吹<br />MAX　吸 → 吸 → 吹 → 吹 → 吹</div>
        <p>三次换向变成一次，整句动作代价从 35 降到 14。十二调里，C6 最难的调要 {score(c6.worstKey.score)} 分，MAX 最难的调只要 {score(max.worstKey.score)} 分。</p>
        <p>回到开头那三个孔。松键一起吹，C–E–G 变成了 C–F–G。一起吸，D–F–A 变成了 D–E–A。C6 原来有三处能直接吹出 C 大三和弦、三处能吸出 D 小三和弦、两处能吹出 C6 和弦。换成 MAX，这八处连孔指法全没了。</p>
        <p>如果你主吹单音旋律，又想保留 C4–D7 的音域，我会推荐 MAX。经常用和弦托住旋律的话，我会留下 C6。</p>
        <TuningDiagram result={max} />
      </section>

      <section id="periodic">
        <h2>四孔循环 · {score(periodic.score)} 分</h2>
        <Tradeoffs advantage="旋律均分最低，十二个大调之间只差 1.7 分。"
          drawback="改造和学习成本都很高。标准琴要改九个孔，大部分指法要重学。" />
        <p><strong>如果从零设计一把琴，十二个调能不能一样好吹？</strong>看这张五度圈，最容易的调 {score(bestKey(periodic).score)} 分，最难的调 {score(periodic.worstKey.score)} 分。整圈只差 {score(periodic.worstKey.score - bestKey(periodic).score)} 分。</p>
        <p>这是我们在严格四孔循环、按键统一升半音的方案里找到的理论最佳。第一组吹 C4、G♭4、A♭4、B♭4，吸 D4、E4、G♭4、C5。往后每组升一个八度，最高到 D♭7。</p>
        <p>对照一下标准琴，48 个音位里有 36 个变了。原来第 2 孔吹出的 E，现在要吸。原来第 3 孔一吹就是 G，现在得按键吸才能在这个孔得到 G。练熟的旋律，几乎每一句都得重新找位置。</p>
        <p>这套布局更适合愿意从头练一套指法的人。对已经练了很多年的演奏者，省下的动作值不值得这些时间，五度圈回答不了。</p>
        <TuningDiagram result={periodic} />
      </section>

      <section id="summary">
        <h2>六种调音，怎么选？</h2>
        <div className="tuning-table-scroll">
          <table className="tuning-summary">
            <thead><tr><th scope="col">调音</th><th scope="col">均分</th><th scope="col">音域</th><th scope="col">主要取舍</th></tr></thead>
            <tbody>{results.map(result => <tr key={result.tuning}>
              <th scope="row">{HARMONICA_TUNING_NAMES[result.tuning]}</th>
              <td>{score(result.score)}</td><td>{pitchLabel(result.range.low)}–{pitchLabel(result.range.high)}</td>
              <td>{tradeoffs[result.tuning]}</td>
            </tr>)}</tbody>
          </table>
        </div>
        <p>真要选琴，我会先翻一遍自己最常吹的曲子。最低和最高的音在哪儿？有没有几处舍不得丢的和弦？然后再回到五度圈，看自己常用的那几个调。</p>
        <p><strong>经常移调，试试减音阶。常吹和弦，选 C6。专注单音又要完整音域，选 MAX。曲子都在中音区，全吹吸值得一试。</strong>只有当你愿意把改琴和重新练习的时间也算进去，四孔循环的低分才有实际意义。</p>
      </section>

      <section id="model">
        <h2>附录　好不好吹，怎么算？</h2>
        <p>把一串音交给模型，它会先找出整句最省力的指法，再看看中间几个音还有多少好用的替代位置。最后才把成千上万条短句汇成一个分数。和弦、音域和学习成本留给选琴时单独判断。</p>
        <h3>1　为什么用五个音？</h3>
        <p>按十二个大调分别建立从低到高的音高表。以主音为起点，大调的半音偏移为 0、2、4、5、7、9、11，按八度延伸并截取指定音域。以表中每个音为起点，连续移动四步。步长指表中相邻位置的序号差，±1 是调内二度，±2 是调内三度。超出边界的路径舍去，跨八度仍按原方向计步。</p>
        <p>统一取五音，使每句都含四次衔接、三个可考察备选的内部音，并能完整观察四次连续换向。下面用数字表示音级，按步长和方向把短句分为互斥的三类。</p>
        <h3>2　音型的定义、枚举与去重</h3>
        <p><strong>单向二度。</strong>四步均为二度且方向相同，如 1–2–3–4–5。上行和下行共两种方向组合，用于测量持续向一个方向移动时的衔接。</p>
        <p><strong>折返二度。</strong>四步均为二度，方向至少改变一次。在 2⁴ 种方向组合中去掉两种单向走法，剩下 14 种。1–2–3–2–1 折返一次，1–2–1–2–1 折返三次。音高折返由音型决定，吹吸换向由指法决定，同一音型在不同调音上可能产生不同的气向序列。</p>
        <p><strong>二度混合三度。</strong>恰有一步为三度，其余三步为二度。三度可在四个位置出现，每步方向独立，共 4 × 2⁴ = 64 种组合。1–2–3–5–4 和 1–3–2–3–4 均纳入，前者的三度出现在第三步，后者出现在第一步。1–2–3–5–3 含两次三度，予以排除。该组检验一次跳进对前后级进的影响。</p>
        <p>同一调内，按绝对音高逐项比较正序和逆序，保留较小者，回文只计一次。反向演奏保留孔距、换键次数以及每段连续换向的长度，故最小代价与备选收益均不变。相同音型在不同八度仍分别计入。跨调出现的同一串音高按各调音级重新赋权。</p>
        <p>按上述顺序，{low}–{high} 的三类样本分别为 169、1,737、5,720 组。计数汇总十二调，表示参与评分的短句数，各类对总分的影响另由权重规定。</p>
        <h3>3　动作代价与最优指法</h3>
        <p>用孔号、气向、按键状态描述一次发音。设 d 为相邻两音孔号差的绝对值，b 和 s 分别表示气向与按键状态是否变化，变化取 1，保持取 0。令 r 为截至当前的连续换向次数，同向时归零。单次转换代价定义为</p>
        <div className="tuning-formula">c = 2d² + 2 max(0, d − 1) + 6b + s + 3 min(3, max(0, r − 1))</div>
        <p>平方项体现远距离移孔的定位负担。按键状态不变且此前未连续换向时，相邻孔换向计 8 分，跳过一孔同向计 10 分。连续四次换向的气向代价为 6 + 9 + 12 + 15 = 42 分。由此，连续交替时多移一孔有时反而有利。上述系数表达对动作难度相对次序的假设。</p>
        <p>对短句中每个音列出全部可用音位，以当前音位和连续换向次数为状态。初始发音代价为零，逐音将每个前驱状态的累计代价与本次转换代价相加，保留到达各状态的最小值。末音所有状态中的最小值记作 C*。保留换向历史可以区分到达同一音位后继续演奏的代价。</p>
        <div className="tuning-formula">V₁(x, 0) = 0　　Vᵢ(y, r′) = min [Vᵢ₋₁(x, r) + c(x, y, r′)]</div>
        <p>x、y 是相邻两音各自可用的音位。最小值遍历所有能到达 y 且产生 r′ 的前驱。换向时 r′ = min(4, r + 1)，同向时 r′ = 0。第四次以后附加代价恒定，因此截断计数不会损失最优解。代价相同优先展示按键发音次数较少的路径。</p>
        <h3>4　同音异位的收益</h3>
        <p>较优的替代指法已经通过路径选择降低 C*。为衡量演奏者还剩多少选择，依次固定短句的每个内部音，改用其他孔位或气向，再优化整句。按键状态单独变化不另算一种备选。同一孔位与气向只取最小代价，将各备选相对 C* 的增量 δₖ 从小到大排列，k 从 1 起计。</p>
        <div className="tuning-formula">Rᵢ = ∑ₖ 2⁻ᵏ max(0, 1 − δₖ / 2)　　R = ∑ᵢ Rᵢ / (n − 2)</div>
        <p>首个等成本备选贡献 0.5，第二个贡献 0.25，增量达到 2 分时贡献为零。灵活度 R 反映近似等价的选择余量。对 n 音短句，i 取 2 至 n − 1，调整后每步代价为 max(0, C* − 2R) / (n − 1)。</p>
        <p>以标准调音 F 大调的 3–4–5–7–6 为例。A4、B♭4、C5、E5、D5 可依次用 3 孔吸、3 孔按键吸、4 孔吹、6 孔吹、5 孔吸。四步代价为 1、9、10、8，合计 28。将 C5 改用 5 孔吹，整句仍为 28，改用 4 孔按键吸则为 31。两个备选的增量为 0 和 3，只有前者贡献 0.5。其余两个内部音没有备选，故 R = 0.5 / 3，调整后每步代价由 7 降至 6.917。</p>
        <p>只评内部音，以便同时检验进入和离开该音的代价。容差取 2，相当于一次相邻孔同向、同键移动。备选按名次减半，使一处大量重复音的收益有界。即使三个内部音都有许多等价备选，整句减免也小于 2 分。</p>
        <h3>5　音级权重和组内难度</h3>
        <p>先在每个大调的每类音型内部赋权。设音级系数 a，主音、属音和第六级取 1.2，其余调内音取 1。主音与属音常作旋律支点，第六级兼为关系小调主音。这里用相同的 20% 加成温和提高三者的影响，实际出现频率仍待语料检验。</p>
        <div className="tuning-formula">w = (a₁ + a₂ + a₃ + a₄ + a₅) / 5　　pⱼ = wⱼ / ∑w</div>
        <p>每次出现都计入，重复音也按次数计算。1–2–3–2–1 与上例 3–4–5–7–6 的 w 均为 1.08。分母仅累加同调同类的 w。音级权重只改变短句在统计中的占比，最优指法仍按原动作代价求解。</p>
        <p>令 qⱼ 为调整后的每步代价，μ = ∑pⱼqⱼ。将短句按 qⱼ 从高到低排列，取累计权重最靠前的 10%，以其加权和除以 0.1 得到 T。例如已累计 8%，下一句占 5%，只取其中 2 个百分点。该方法让少数难句影响结果，避免由单一极端值决定整组难度。</p>
        <div className="tuning-formula">F = 10 × (0.7μ + 0.3T)</div>
        <p>均值占七成，保持日常衔接为主。困难部分占三成，使连续换向等局部瓶颈能在均分中体现。乘 10 方便读数，分数越低越容易，无固定上限。</p>
        <h3>6　音型权重与十二调汇总</h3>
        <p>以持续级进为基准，依次考虑折返和一次跳进，三类整句的相对权重设为 1、λ、λ²。取 λ = 0.5，得到 4∶2∶1，分别占 57.14%、28.57%、14.29%。这样只需一个参数就能检验改变级进偏好的影响，也避免混合组因组合数量最多而主导结果。</p>
        <div className="tuning-formula">D = (4F<sub>单向</sub> + 2F<sub>折返</sub> + F<sub>混合</sub>) / 7</div>
        <p>权重作用于整组短句。混合组每四步只有一步三度，因此在加入困难部分的额外权重之前，三度在全部衔接中的加权占比为 1/7 × 1/4 = 1/28，约 3.57%。该比例表明模型主要衡量级进能力，不能据此推断频繁跳进时的表现。</p>
        <p>以标准调音 F 大调为例。单向二度有 15 句，μ = 3.3904，T = 4.5000，得 37.23 分。折返二度和混合组各有 153 句和 506 句，分别得 58.43 分和 54.53 分。合并后 D ≈ (4 × 37.23 + 2 × 58.43 + 54.53) / 7 ≈ 45.76。</p>
        <p>十二个大调等权平均作为调音总分，另报最大值和极差，分别描述最难调与调间差异。灵活度先按 pⱼ 对 R 求均值，再采用相同的音型和调别权重，以百分数显示，不追加困难部分权重。所有汇总均在舍入前完成。</p>
        <PatternComparison />
        <h3>7　五度圈和音位图怎么看？</h3>
        <p>五度圈圆心是十二调均分，扇区是各调的分数，20 到 95 分由绿变红。下方的 48 格则逐一固定中间音位，前后各接相差半音或全音的可奏音，允许折返。每组三音求最小动作代价，除以两步再取平均，按每步 1.5 到 9 分着色。这能看出同一个音在哪个位置更好接，格子颜色不再计入总分。</p>
        <p>为了让音域较宽的方案也比到两端，我们另用 C4–D♭7 的 9,684 组短句筛选设计。这个范围内，C6 得 69.82 分，MAX 得 52.30 分，四孔循环得 34.64 分。正文和六张图统一使用六种调音都能覆盖的 {low}–{high}。</p>
        <p>这些权重代表我们对旋律演奏的判断。模型还没有计入速度、长句换气和个人习惯，也没有用实奏数据校准。分数适合用来找值得试的指法，最后还得拿起琴来吹一吹。</p>
      </section>
    </article>
  </main>
}
