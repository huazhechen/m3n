import { useRef } from 'react'
import { CopyTuningArticle } from '../components/CopyTuningArticle'
import tuningImages from 'virtual:m3n-harmonica-tuning-svg'
import { TopNav } from '../components/TopNav'
import { HARMONICA_TUNINGS, HARMONICA_DIFFICULTY, harmonicaDifficultyBand } from '../lib/harmonica-diagram'
import { HARMONICA_KEYS, HARMONICA_TUNING_NAMES } from '../lib/harmonica-scales'
import { evaluateHarmonicaTuning } from '../lib/harmonica-tuning-evaluation'
import '../styles/harmonica-tunings.css'

const results = HARMONICA_TUNINGS.map(evaluateHarmonicaTuning)
const [standard, c6, diminished, fullBlowDraw, s2, bebop, periodic] = results
const score = (value: number) => value.toFixed(1)
const familyNames = { steps: '单向二度', turns: '折返二度', mixed: '二度混合三度' }
const fMajor = standard.keys[5]!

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
  const article = useRef<HTMLElement>(null)
  return <main className="tools-page">
    <TopNav />
    <CopyTuningArticle article={article} />
    <article ref={article} className="tunings-article">
      <header className="tunings-intro">
        <h1>从“五调不适”到十二调都好吹——半音阶口琴调音的终极答案</h1>
        <p>我用一套旋律难度评分方法，比较了四种常见调音在各自完整音域内的表现。结果印证了龙登杰提出的“五调不适”，也让我找到了两条改进路线。S2 保留标准琴的完整音域，ATON 则把十二个大调都带进了好吹档。</p>
      </header>

      <h2 id="common-tunings">第一章　常见调音分析</h2>
      <section id="comparison">
        <h3>标准调音：“五调不适”确实存在</h3>
        <Tradeoffs advantage="普及度最高，四孔一组，按八度规律重复。降号调整体表现出色，和弦演奏能力强。"
          drawback="“五调不适”问题严重，C 音重复过多，浪费了宝贵的音位资源。" />
        <KeyRatings result={standard} />
        <TuningDiagram result={standard} />
      </section>

      <section id="c6">
        <h3>C6：十二调都更省力，五个难调依然难吹</h3>
        <Tradeoffs advantage="把第 4、8 孔重复的吹音 C 改为 A，按键后就能吹出 B♭。遇到 A 和 B♭，可以顺着前后的气向选择吹或吸。"
          drawback="普及度不及标准调音，对 G、A、B、D、E 五个大调的改善有限。" />
        <KeyRatings result={c6} />
        <TuningDiagram result={c6} />
      </section>

      <section id="diminished">
        <h3>减音阶：十二调更均衡，但改善有限</h3>
        <Tradeoffs advantage="指法向右平移一孔就升高小三度，三种把位就能吹遍十二调。各调之间的难度差距也更小。"
          drawback="普及度极低，从标准调音转过来得重新熟悉吹吸和按键指法。好吹的调从五个减至四个，仍有四个调难吹。" />
        <KeyRatings result={diminished} />
        <TuningDiagram result={diminished} />
      </section>

      <section id="full-blow-draw">
        <h3>全吹吸：彻底解决“五调不适”，但牺牲了音域和指法的规整性</h3>
        <Tradeoffs advantage="十二调平均难度大幅下降，没有一个调难吹。尤其是 C、D、F、G、B♭，难度都低于 10 分。"
          drawback="普及度极低，音域缩至 E4–B♭6，也打破了四孔循环和按键升半音的规律。" />
        <KeyRatings result={fullBlowDraw} />
        <TuningDiagram result={fullBlowDraw} />
      </section>

      <h2 id="new-tunings">第二章　我的调音方案</h2>
      <div id="s2">
        <section id="s2-solo">
          <h3>S2：互换每组第二孔的吹吸，告别“五调不适”</h3>
          <p>S2 取自 Swap 2。直接从标准调音出发，把第 2、6、10 孔的吹 E、吸 F 换成吹 F、吸 E，按键音也跟着互换。其余各孔保持原样。</p>
          <p>这能减少连续的吹吸换向。以 G 大调的 D–E–F♯–G–A 为例，原来要吸、吹、吸、吹、吸。换成 S2 后，前两个音连吸，中间两个音连吹，最后再吸。五个音只需换向两次。</p>
          <Tradeoffs advantage={`保留 C4–D7 完整音域和四孔循环。十二调平均难度从 ${score(standard.score)} 降至 ${score(s2.score)} 分，下降 ${score(100 * (1 - s2.score / standard.score))}%。原先五个难调全部退出难吹档。`}
            drawback="原来连吹前三孔的 C 大三和弦、连吸前三孔的 D 小三和弦都失去了。第 4、8 孔仍重复下一孔的吹音 C。" />
          <KeyRatings result={s2} />
          <TuningDiagram result={s2} />
        </section>

        <section id="s2-bebop">
          <h4>S2-Bebop：十个大调好吹，S2 系列首选</h4>
          <p>保留 S2 每组第二孔的吹吸互换，再叠加 Bebop 调音。把第 4、8 孔的吹音从 C 降到 B♭，按键后吹 B。这样 B♭ 和 B 都能根据前后音选择吹或吸，第 12 孔仍保留高音 D7。</p>
          <p>受益最大的是 B 大调，难度从 {score(s2.keys[11]!.score)} 降至 {score(bebop.keys[11]!.score)} 分。E 大调也跨过了 48 分这条线，进入好吹档。</p>
          <Tradeoffs advantage={`十二个调的难度都比 S2 基础版低，均分进一步降至 ${score(bebop.score)} 分。只剩 D、A 两个调落在能吹档，最难的 A 大调也只有 ${score(bebop.worstKey.score)} 分。`}
            drawback="仍然缺少标准琴常用的连孔和弦，还要重新熟悉第 4、8 孔。" />
          <KeyRatings result={bebop} />
          <TuningDiagram result={bebop} />
        </section>
      </div>

      <section id="periodic">
        <h3>ATON：四孔循环下的旋律演奏极限，十二调都好吹</h3>
        <p>如果只保留四孔循环和按键升半音这两条规则，旋律演奏的理论上限在哪里？</p>
        <p>我用这套评分方法比较了 496,440 种覆盖 C4–D♭7 的四孔排列。十二调平均难度最低的方案仅为 {score(periodic.score)} 分。我取 Atonality 的前四个字母，将它命名为 <strong>ATON</strong>。</p>
        <p><strong>先看第一组四孔。</strong>松开按键，从左往右读，吹、吸两行各有一次跨越六个半音的跳进，其余相邻两孔都相隔一个全音。</p>
        <div className="tuning-formula">吹　C4 → G♭4 → A♭4 → B♭4　（6、2、2 个半音）<br />吸　D4 → E4 → G♭4 → C5　（2、2、6 个半音）</div>
        <p>把两行合起来看，每孔的吹吸音恰好相隔一个全音。第 1、4 孔吸音较高，第 2、3 孔吹音较高。整组向右移四孔，所有音升高一个八度。</p>
        <p><strong>两行在 G♭ 和 C 处接上了。</strong>第 2 孔吹和第 3 孔吸都是 G♭，第 4 孔吸和下一组第 1 孔吹都是 C。按键后又多了 G 和 D♭ 两个替代音。遇到这些音，就能顺着前后音选择连吹或连吸。</p>
        <Tradeoffs advantage="十二个大调全部好吹，最容易和最难的调只差 2.7 分。"
          drawback="设计只考虑单音旋律，放弃了对和声的兼顾，改造和学习成本都很高。" />
        <KeyRatings result={periodic} />
        <TuningDiagram result={periodic} />
      </section>

      <section id="summary">
        <h2>第三章　终极答案</h2>
        <p><strong>C6　最佳平衡点</strong><br />兼顾旋律与和声，改动小，熟悉标准调音的琴友也容易适应。</p>
        <p><strong>S2　保住音域，告别“五调不适”</strong><br />基础版只需互换每组第二孔的吹吸。想让更多调好吹，推荐 S2-Bebop。</p>
        <p><strong>ATON　把旋律演奏推向极致</strong><br />在我们评估的四孔循环方案中，ATON 的平均难度最低，十二个调都好吹。</p>
      </section>

      <section id="model">
        <h2>附录　旋律难度评分方法</h2>
        <p data-tieba="只评估十二大调中的单音旋律，分数越低越省力。">这套方法评估的是<strong>在十二个大调中连续演奏单音旋律的难度</strong>。分数越低，说明在同类短句中，演奏者通常能用更少的移孔、换气向和按键动作完成衔接。</p>
        <h3>评估范围与权重总览</h3>
        <p data-tieba="">先计算每句旋律的动作成本，再用同音替代指法的灵活度抵扣部分成本，最后分音型、分调汇总。表中的点数衡量动作负担，权重决定各类样本在汇总时的占比。</p>
        <table className="tuning-method" aria-label="评估维度与权重总览">
          <thead><tr><th scope="col">评估维度</th><th scope="col">计分方式与权重</th></tr></thead>
          <tbody>
            <tr><th scope="row">旋律音型</th><td>单向二度、折返二度、二度混合三度按 <strong>4∶2∶1</strong> 合并。</td></tr>
            <tr><th scope="row">动作负担</th><td>相邻移孔 2 点，跳过一孔 10 点，首次吹吸换向 6 点，切换按键 1 点。连续换向逐次加重。</td></tr>
            <tr><th scope="row">替代指法</th><td>同等省力的备选依次贡献 0.5、0.25、0.125……取中间三个音的平均灵活度，乘 2 抵扣整句成本。</td></tr>
            <tr><th scope="row">音级重要性</th><td>1、5、6 级权重为 1.2，其余调内音为 1。五个音的均值决定短句权重。</td></tr>
            <tr><th scope="row">难句影响</th><td>全部短句均值占 <strong>2/3</strong>，最难 10% 的均值占 <strong>1/3</strong>。两项都按短句权重计算。</td></tr>
            <tr><th scope="row">调性分布</th><td>十二个大调等权，每调占总分的 1/12。</td></tr>
          </tbody>
        </table>
        <p data-tieba="音域只限定取样范围。和声、普及度、改造与学习成本、速度、气息、乐器响应和个人习惯均不计分。"><strong>未计入评分的因素。</strong>音域决定取样边界，宽窄本身不加减分。和弦与伴奏能力、普及度、改造和学习成本只用于选琴建议。模型也未模拟速度、长句气息分配、乐器响应或个人演奏习惯。</p>
        <p data-tieba=""><strong>适用范围。</strong>样本限于大调内以二度、三度为主的五音短句。小调、调外音、四度及以上跳进和完整曲目的演奏难度不在本次评估范围内。</p>

        <h3>1　取样范围与音型权重</h3>
        <p data-tieba="各调音按完整音域取样，每句五音。数字表示大调音级，二度走一级，三度走两级。">在每种调音的完整音域内，逐一生成十二个大调的五音短句。每句包含四次衔接，二度表示移到相邻音级，三度表示跳过一个音级。表中数字代表大调音级。</p>
        <table className="tuning-method" aria-label="音型与权重">
          <thead><tr><th scope="col">音型</th><th scope="col">取样规则与示例</th><th scope="col">权重</th></tr></thead>
          <tbody>
            <tr><th scope="row">单向二度</th><td>连续上行或下行，如 1–2–3–4–5</td><td>4</td></tr>
            <tr><th scope="row">折返二度</th><td>全程级进，至少折返一次，如 1–2–3–2–1</td><td>2</td></tr>
            <tr><th scope="row">二度混合三度</th><td>三次二度和一次三度，跳进位置与方向不限，如 1–2–3–5–4</td><td>1</td></tr>
          </tbody>
        </table>
        <p data-tieba="">单向级进最能反映连续吹奏的流畅性，因此权重最高。折返用于考察方向变化，混合音型补充考察小跳。三类音型按 <strong>4∶2∶1</strong> 汇总，样本最多的混合音型只占七分之一。</p>
        <p data-tieba="同调同音型的正反序只算一次。各组取加权平均，避免音域宽、样本多影响结果。">同一调、同一音型内，正序和逆序的动作代价相同，只计一次。标准调音共 9,978 句，全吹吸共 7,626 句。各组分别计算加权平均，音域较宽的调音不会因样本多而额外加分。</p>

        <h3>2　动作成本与指法选择</h3>
        <p>首音不计成本。每次衔接分别计算移孔、吹吸换向和按键操作的成本，三项相加。模型用动态规划比较整句指法，选择四次衔接总成本最低的方案。</p>
        <table className="tuning-method" aria-label="单次衔接的动作成本">
          <thead><tr><th scope="col">动作</th><th scope="col">计分规则</th></tr></thead>
          <tbody>
            <tr><th scope="row">移孔</th><td>同孔 0 点，相邻孔 2 点，跳过一孔 10 点，跳过两孔 22 点。孔距的平方乘 2，每跳过一孔再加 2 点。</td></tr>
            <tr><th scope="row">吹吸换向</th><td>连续换向依次计 6、9、12、15 点。保持气向计 0 点，下一次换向从 6 点重新计算。</td></tr>
            <tr><th scope="row">按键</th><td>按下或松开各计 1 点，保持原状态计 0 点。</td></tr>
          </tbody>
        </table>
        <p data-tieba="按键不变时，邻孔首次换向需 8 点，连续第三次需 14 点，跨一孔连吹只需 10 点。">按键不变时，从第 2 孔吹到第 3 孔吸，首次换向共需 8 点，略低于直接移到第 4 孔吹的 10 点。如果这是连续第三次换向，相邻孔换向就要 14 点，此时跨孔连吹更省力。</p>

        <h3>3　同音替代与灵活度</h3>
        <p data-tieba="依次固定中间三个音的各个指法，重算整句最低成本。同孔同气向的指法归为一组。">同一个音有多种吹法时，模型根据前后音判断替代指法的价值。依次固定短句中间三个音的每一种指法，重新计算整句最低成本。孔位和气向都相同、仅按键状态不同的指法归为一组。</p>
        <p data-tieba="除最优指法外，备选按成本升序排列，权重从 0.5 起逐次减半。与最优同成本取全权重，多 1 点折半，多 2 点及以上不计。">每个音除最优指法外，其余指法按整句成本从低到高排列。第一种备选的基础权重为 0.5，第二种为 0.25，此后依次减半。成本相同的备选保留全部权重，多 1 点的权重减半，多 2 点及以上的权重为零。</p>
        <p data-tieba="例：标准调音 F 大调 3–4–5–7–6，中间的 C5 有三种吹法。"><strong>算例　标准调音，F 大调，3–4–5–7–6。</strong>中间的第 5 级音是 C5，以下三种指法对应不同的整句成本。</p>
        <table className="tuning-method" aria-label="C5 的替代指法">
          <thead><tr><th scope="col">C5 指法</th><th scope="col">整句成本</th><th scope="col">灵活度贡献</th></tr></thead>
          <tbody>
            <tr><th scope="row">第 4 孔吹</th><td>28 点</td><td>基准指法</td></tr>
            <tr><th scope="row">第 5 孔吹</th><td>28 点</td><td>同成本，计 0.5</td></tr>
            <tr><th scope="row">第 4 孔按键吸</th><td>31 点</td><td>多 3 点，计 0</td></tr>
          </tbody>
        </table>
        <p data-tieba="每音的备选贡献相加，取中间三音的均值，乘 2 抵扣整句成本，最低减至零。例中仅 C5 贡献 0.5，抵扣约 0.33 点，余 27.67 点，四步平均 6.92 点。">先把每个音的备选贡献相加，再取中间三个音的平均值，得到整句灵活度。用灵活度的两倍抵扣整句成本，最低减至零。本例只有 C5 获得 0.5，整句可抵扣约 0.33 点。把剩余的 27.67 点分摊到四次衔接，<strong>平均每步约 6.92 点。</strong></p>

        <h3>4　短句权重与音型评分</h3>
        <p data-tieba="音级权重取五音均值，重复音逐次计算。上例权重为 1.08，只影响统计占比。"><strong>音级权重。</strong>模型适当提高主音、属音和第六级音的比重。1、5、6 级各计 1.2，2、3、4、7 级各计 1。五个音的平均值就是短句权重，重复音逐次计算。上例中 5 和 6 各出现一次，短句权重为 1.08。权重只影响统计占比，指法成本保持不变。</p>
        <p data-tieba="同调同音型按每步成本降序排列，累计取满总权重的 10% 为难句，末句按需取部分。全部与难句的加权均值按 2∶1 合并。"><strong>难句权重。</strong>在同一大调、同一音型内，按每步成本从高到低排列短句，累计取满总权重的 10%，末句只取所需份额。全部短句的加权平均成本占 2/3，最难这一成的加权平均成本占 1/3。</p>
        <p data-tieba="结果乘 10 得原始分，再平方除以 90，放大高难度区间的差异。90 分换算后仍为 90，分数可超过 90。"><strong>分数换算。</strong>将上述结果乘 10 得到原始分，再将原始分平方后除以 90。相邻孔移位、首次换向和切换按键合计 9 点，对应原始分 90，换算后仍为 90 分。平方换算放大高难度区间的差异，分数可以超过 90。</p>

        <h3>5　调性评分与图表解读</h3>
        <p>三类音型分别完成换算，再按 4∶2∶1 加权平均。以标准调音的 F 大调为例，三项得分如下。</p>
        <table className="tuning-method" aria-label="标准调音 F 大调分项得分">
          <thead><tr><th scope="col">音型</th><th scope="col">原始分</th><th scope="col">换算分</th><th scope="col">权重</th></tr></thead>
          <tbody>{fMajor.families.map(family => <tr key={family.family}>
            <th scope="row">{familyNames[family.family]}</th>
            <td>{family.linearScore.toFixed(2)}</td><td>{family.score.toFixed(2)}</td><td>{Math.round(family.weight * 7)}</td>
          </tr>)}</tbody>
        </table>
        <p><strong>F 大调综合难度为 {score(fMajor.score)} 分，属于好吹档。</strong>五度圈按未舍入的分数着色，低于 48 分为好吹，48 分至不足 72 分为能吹，72 分及以上为难吹。五度圈由绿经黄渐变到红，绿色越深越容易，红色越深越难。圆心是十二个大调的等权平均分。</p>
        <p data-tieba="48 个音位单独着色，不计入总分。固定中间指法，前后各取相差半音或全音的音，逐组求最省力指法，再取每步平均成本。越绿越容易，越红越难。"><strong>下方 48 个音位的颜色</strong>表示局部衔接成本。固定中间音的指法，前后各选一个与它相差半音或全音的音，逐组求最省力的指法，再取每步平均成本。越绿越容易衔接，越红越费力。这项指标单独展示，不计入十二调均分。</p>
        <p>以上权重与平方换算属于模型假设，仍需实奏验证。</p>
      </section>

      <section id="references">
        <h3>参考资料</h3>
        <p>龙登杰《论半音阶口琴的调性选择——五调不适》，《华夏口琴》第六期。</p>
        <p>Anonymous《口琴减音阶调音考——“无调不适”》，知乎。</p>
      </section>
    </article>
  </main>
}
