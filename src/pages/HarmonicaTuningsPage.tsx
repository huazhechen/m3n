import { useRef, useState } from 'react'
import { CopyTuningArticle } from '../components/CopyTuningArticle'
import tuningImages from 'virtual:m3n-harmonica-tuning-svg'
import { TopNav } from '../components/TopNav'
import { HARMONICA_TUNINGS, HARMONICA_DIFFICULTY, harmonicaDifficultyBand } from '../lib/harmonica-diagram'
import { HARMONICA_KEYS, HARMONICA_TUNING_NAMES } from '../lib/harmonica-scales'
import { evaluateHarmonicaTuning } from '../lib/harmonica-tuning-evaluation'
import '../styles/harmonica-tunings.css'

const results = HARMONICA_TUNINGS.map(evaluateHarmonicaTuning)
const [standard, c6, diminished, fullBlowDraw, max, periodic] = results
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
  const image = useRef<HTMLImageElement>(null)
  const [png, setPng] = useState('')
  const [message, setMessage] = useState('')

  function download() {
    const img = image.current
    if (!img?.naturalWidth) {
      setMessage('图片尚未载入，请稍后重试。')
      return
    }
    try {
      let url = png
      if (!url) {
        const canvas = document.createElement('canvas')
        canvas.width = img.naturalWidth * 4
        canvas.height = img.naturalHeight * 4
        const context = canvas.getContext('2d')
        if (!context) throw new Error('Canvas unavailable')
        context.drawImage(img, 0, 0, canvas.width, canvas.height)
        url = canvas.toDataURL('image/png')
        if (!url.startsWith('data:image/png')) throw new Error('PNG unavailable')
        setPng(url)
      }
      const link = document.createElement('a')
      if ('download' in link) {
        link.href = url
        link.download = `图${results.indexOf(result) + 1}-${name}调音.png`
        document.body.append(link)
        link.click()
        link.remove()
      }
      setMessage('上图已切换为高清 PNG，可长按存入照片。')
    } catch {
      setMessage('高清图片生成失败，请刷新后重试。')
    }
  }

  return <figure className="tuning-diagram">
    <img ref={image} src={png || tuningImages[result.tuning]} width="618" height="588" loading="lazy"
      alt={`${name}调音，十二大调综合分与绝对音高的 48 音位衔接难度`} />
    <figcaption>图 {results.indexOf(result) + 1}　{name}调音的调别难度与音位衔接代价</figcaption>
    <div className="tuning-download">
      <button type="button" onClick={download} aria-label={`下载${name}调音高清 PNG`}>下载高清 PNG</button>
      <span role="status">{message}</span>
    </div>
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
        <p>我设计了一套旋律难度评分方法，比较了四种常见调音在各自完整音域内的表现，结果印证了龙登杰提出的“五调不适”。综合旋律、和声与上手成本，我认为 <strong>C6 是最佳调音方案</strong>。如果更看重旋律表现，我还提出了两种新方案。<strong>C6S</strong> 在保留完整音域的同时解决了“五调不适”，<strong>Cm7</strong> 则让十二个大调都好吹。</p>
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
      <section id="max">
        <h3>C6S：在 C6 基础上互换每组第二孔的吹吸，彻底解决“五调不适”</h3>
        <p>把第 2、6、10 孔从吹 E、吸 F 改为吹 F、吸 E，按键音也随之对调，其余孔保持不变。</p>
        <Tradeoffs advantage="相比 C6，十二个大调的旋律难度均有下降，平均分降低 43%。五个难调全部退出难吹档，C4–D7 的完整音域和四孔循环得以保留。"
          drawback="常用的连孔和弦和三度双音大幅减少，改造和适应新指法的成本也高于 C6。" />
        <p><strong>失去 C、Dm、Am，新增 F。</strong>松开按键，同时吹或吸相邻三孔，C6S 在全琴任何位置都奏不出完整的 C 大三和弦、D 小三和弦或 A 小三和弦。作为补充，同时吹第 4–6 孔或第 8–10 孔，可以奏出 F 大三和弦的第一转位（A、C、F）。</p>
        <p><strong>相邻三度双音减少了 75%。</strong>松开按键，同时吹或吸相邻两孔，全琴共有 22 种组合。C6 有 10 组小三度和 6 组大三度，C6S 只剩 4 组小三度，大三度一组也没有。即使很少用完整和弦，习惯用三度双音点缀旋律的琴友也会受到影响。</p>
        <KeyRatings result={max} />
        <TuningDiagram result={max} />
      </section>

      <section id="periodic">
        <h3>Cm7：十二个大调都好吹，每组四孔齐吹就是小七和弦</h3>
        <p>这次我给自己定了三条规则。每四孔升一个八度，按键一律升半音。把按键音也算上，右孔最低音不能低于左孔最高音。</p>
        <p>从 C4 起排，保留半音齐全的方案，把整体互换吹吸的排列算作一种，共有 908 种。按各自完整音域评分，下面这组的十二调平均难度最低，为 {score(periodic.score)} 分。</p>
        <div className="tuning-formula">吹　C4 → E♭4 → G4 → B♭4<br />吸　D4 → E4 → G♭4 → A♭4</div>
        <p>松键时，吸气音依次相隔一个全音。同时吹响前三孔是 Cm，后三孔是 E♭ 大三和弦，四孔一起吹正好组成 C 小七和弦，因此我把这套调音命名为 <strong>Cm7</strong>。</p>
        <Tradeoffs advantage="十二个大调全部好吹。松键时有 9 组相邻三度双音，算上按键，连续三孔能吹出 4 种大小三和弦。"
          drawback="音域缩至 C4–B6，比标准调音少了最高的三个半音。改琴和重新学习指法的成本都很高。" />
        <KeyRatings result={periodic} />
        <TuningDiagram result={periodic} />
      </section>

      <section id="summary">
        <h2>第三章　终极答案</h2>
        <h3>综合首选 C6，兼顾旋律与和声</h3>
        <p>标准调音最普及，却有“五调不适”的短板。C6 只需改动第 4、8 孔的吹音，就为 A 和 B♭ 增加了替代指法。十二个大调都更省力，完整音域和四孔循环也都保留了。</p>
        <p>更难得的是，C6 保留了松键三连孔的 C、Dm 和弦，还新增了 Am 和弦。<strong>松键相邻三度双音从 14 组增至 16 组。</strong>综合旋律、和声与上手成本，我认为 C6 是最佳调音方案。</p>

        <h3>只追求旋律表现，还有两个选择</h3>
        <p><strong>想保留完整音域，选 C6S。</strong>它解决了 C6 仍有的“五调不适”。代价是松键三连孔失去了 C、Dm、Am 和弦，松键相邻三度双音从 16 组减至 4 组。</p>
        <p><strong>想让十二个大调都好吹，选 Cm7。</strong>松键相邻三度双音增加到 9 组，代价是最高音降至 B6，整套指法也要重新学。</p>
      </section>

      <section id="model">
        <h2>附录　旋律难度评分方法</h2>
        <p>这套方法评估的是<strong>在十二个大调中连续演奏单音旋律的难度</strong>。分数越低，说明在同类短句中，演奏者通常能用更少的移孔、换气向和按键动作完成衔接。</p>
        <h3>评估范围与权重总览</h3>
        <p>先计算每句旋律的动作成本，再用同音替代指法的灵活度抵扣部分成本，最后分音型、分调汇总。表中的点数衡量动作负担，权重决定各类样本在汇总时的占比。</p>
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
        <p><strong>未计入评分的因素。</strong>音域决定取样边界，宽窄本身不加减分。和弦与伴奏能力、普及度、改造和学习成本只用于选琴建议。模型也未模拟速度、长句气息分配、乐器响应或个人演奏习惯。</p>
        <p><strong>适用范围。</strong>样本限于大调内以二度、三度为主的五音短句。小调、调外音、四度及以上跳进和完整曲目的演奏难度不在本次评估范围内。</p>

        <h3>1　取样范围与音型权重</h3>
        <p>在每种调音的完整音域内，逐一生成十二个大调的五音短句。每句包含四次衔接，二度表示移到相邻音级，三度表示跳过一个音级。表中数字代表大调音级。</p>
        <table className="tuning-method" aria-label="音型与权重">
          <thead><tr><th scope="col">音型</th><th scope="col">取样规则与示例</th><th scope="col">权重</th></tr></thead>
          <tbody>
            <tr><th scope="row">单向二度</th><td>连续上行或下行，如 1–2–3–4–5</td><td>4</td></tr>
            <tr><th scope="row">折返二度</th><td>全程级进，至少折返一次，如 1–2–3–2–1</td><td>2</td></tr>
            <tr><th scope="row">二度混合三度</th><td>三次二度和一次三度，跳进位置与方向不限，如 1–2–3–5–4</td><td>1</td></tr>
          </tbody>
        </table>
        <p>单向级进最能反映连续吹奏的流畅性，因此权重最高。折返用于考察方向变化，混合音型补充考察小跳。三类音型按 <strong>4∶2∶1</strong> 汇总，样本最多的混合音型只占七分之一。</p>
        <p>同一调、同一音型内，正序和逆序的动作代价相同，只计一次。标准调音共 9,978 句，全吹吸共 7,626 句。各组分别计算加权平均，音域较宽的调音不会因样本多而额外加分。</p>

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
        <p>按键不变时，从第 2 孔吹到第 3 孔吸，首次换向共需 8 点，略低于直接移到第 4 孔吹的 10 点。如果这是连续第三次换向，相邻孔换向就要 14 点，此时跨孔连吹更省力。</p>

        <h3>3　同音替代与灵活度</h3>
        <p>同一个音有多种吹法时，模型根据前后音判断替代指法的价值。依次固定短句中间三个音的每一种指法，重新计算整句最低成本。孔位和气向都相同、仅按键状态不同的指法归为一组。</p>
        <p>每个音除最优指法外，其余指法按整句成本从低到高排列。第一种备选的基础权重为 0.5，第二种为 0.25，此后依次减半。成本相同的备选保留全部权重，多 1 点的权重减半，多 2 点及以上的权重为零。</p>
        <p><strong>算例　标准调音，F 大调，3–4–5–7–6。</strong>中间的第 5 级音是 C5，以下三种指法对应不同的整句成本。</p>
        <table className="tuning-method" aria-label="C5 的替代指法">
          <thead><tr><th scope="col">C5 指法</th><th scope="col">整句成本</th><th scope="col">灵活度贡献</th></tr></thead>
          <tbody>
            <tr><th scope="row">第 4 孔吹</th><td>28 点</td><td>基准指法</td></tr>
            <tr><th scope="row">第 5 孔吹</th><td>28 点</td><td>同成本，计 0.5</td></tr>
            <tr><th scope="row">第 4 孔按键吸</th><td>31 点</td><td>多 3 点，计 0</td></tr>
          </tbody>
        </table>
        <p>先把每个音的备选贡献相加，再取中间三个音的平均值，得到整句灵活度。用灵活度的两倍抵扣整句成本，最低减至零。本例只有 C5 获得 0.5，整句可抵扣约 0.33 点。把剩余的 27.67 点分摊到四次衔接，<strong>平均每步约 6.92 点。</strong></p>

        <h3>4　短句权重与音型评分</h3>
        <p><strong>音级权重。</strong>模型适当提高主音、属音和第六级音的比重。1、5、6 级各计 1.2，2、3、4、7 级各计 1。五个音的平均值就是短句权重，重复音逐次计算。上例中 5 和 6 各出现一次，短句权重为 1.08。权重只影响统计占比，指法成本保持不变。</p>
        <p><strong>难句权重。</strong>在同一大调、同一音型内，按每步成本从高到低排列短句，累计取满总权重的 10%，末句只取所需份额。全部短句的加权平均成本占 2/3，最难这一成的加权平均成本占 1/3。</p>
        <p><strong>分数换算。</strong>将上述结果乘 10 得到原始分，再将原始分平方后除以 90。相邻孔移位、首次换向和切换按键合计 9 点，对应原始分 90，换算后仍为 90 分。平方换算放大高难度区间的差异，分数可以超过 90。</p>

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
        <p><strong>下方 48 个音位的颜色</strong>表示局部衔接成本。固定中间音的指法，前后各选一个与它相差半音或全音的音，逐组求最省力的指法，再取每步平均成本。越绿越容易衔接，越红越费力。这项指标单独展示，不计入十二调均分。</p>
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
