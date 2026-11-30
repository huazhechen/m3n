import { TopNav } from '../components/TopNav'
import { MetronomePanel } from '../components/MetronomePanel'
import { usePracticeMetronome } from '../hooks/usePracticeMetronome'

export function MetronomePage() {
  const controller = usePracticeMetronome()
  return <main className="tools-page metronome-page">
    <TopNav />
    <section className="metronome-tool" aria-labelledby="metronome-title">
      <h1 id="metronome-title">节拍器</h1>
      <MetronomePanel controller={controller} />
    </section>
  </main>
}
