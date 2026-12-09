import { useLayoutEffect, useRef } from 'react'
import type { RefObject } from 'react'
import { Compartment, EditorState } from '@codemirror/state'
import { EditorView, keymap, lineNumbers, highlightActiveLine, drawSelection } from '@codemirror/view'
import { StreamLanguage, syntaxHighlighting, defaultHighlightStyle, bracketMatching } from '@codemirror/language'
import { autocompletion, completionKeymap } from '@codemirror/autocomplete'
import { history, historyKeymap, defaultKeymap } from '@codemirror/commands'
import { setDiagnostics } from '@codemirror/lint'
import { formatScoreDiagnostic, m3nDirectiveCompletions, m3nDirectiveEnd, lyricGroupEnd, type ScoreDiagnostic, type M3NSyntaxTree } from '@m3n/notation'

export type SourceEditorHandle = { select: (start: number, end?: number, focus?: boolean, options?: { scrollIntoView?: boolean }) => void; selection: () => number }
type SourceEditorProps = {
  value: string
  ariaLabel: string
  onChange: (value: string, position: number) => void
  onSelect?: (position: number) => void
  onBlur?: () => void
  editorRef?: RefObject<SourceEditorHandle | null>
  readOnly?: boolean
  diagnostics?: ScoreDiagnostic[]
  syntaxTree?: M3NSyntaxTree
  onCompositionStart?: () => void
  onCompositionEnd?: () => void
}
const m3nLanguage = StreamLanguage.define({
  startState: () => ({ lyric: false }),
  token(stream, state) {
    if (stream.sol()) state.lyric = /^\s*L\d*:/.test(stream.string)
    if (stream.eatSpace()) return null
    if (state.lyric && stream.peek() === '\\') { stream.next(); stream.next(); return 'string' }
    if (state.lyric && stream.peek() === '(') { stream.pos = lyricGroupEnd(stream.string, stream.pos); return 'string' }
    if (stream.match('//')) { stream.skipToEnd(); return 'comment' }
    if (stream.sol() && stream.match(/(?:N|B|C|L\d*):/)) return 'keyword'
    if (stream.peek() === '{') { stream.pos = m3nDirectiveEnd(stream.string, stream.pos); return 'attributeName' }
    if (stream.match(/\|+|:\|+|\|+:/)) return 'operator'
    if (stream.match(/[0-7X][#b=ed^.~]*/)) return 'number'
    if (stream.match(/[()[\]{}]/)) return 'bracket'
    stream.next(); return null
  },
})

const readonlyConfig = new Compartment()
const editingConfig = new Compartment()

function editingExtensions(latest: RefObject<SourceEditorProps>) {
  return [
    history(),
    keymap.of([...historyKeymap, ...completionKeymap]),
    autocompletion({ override: [context => {
      const word = context.matchBefore(/\{[^}\s]*/)
      if (!word) return null
      return { from: word.from + 1, options: m3nDirectiveCompletions(context.state.doc.toString(), context.pos, latest.current.syntaxTree).map(item => ({
        label: item.label, type: 'keyword',
        apply(view: EditorView, _completion: unknown, from: number, to: number) {
          const closing = view.state.doc.sliceString(to, to + 1) === '}' ? 1 : 0
          view.dispatch({ changes: { from, to: to + closing, insert: item.insert }, selection: { anchor: from + (item.cursorOffset ?? item.insert.length) } })
        },
      })) }
    }] }),
  ]
}

export function SourceEditor(props: SourceEditorProps) {
  const container = useRef<HTMLDivElement>(null)
  const viewRef = useRef<EditorView | null>(null)
  const editingEnabled = useRef(!props.readOnly)
  const diagnosed = useRef(false)
  const latest = useRef(props)
  useLayoutEffect(() => { latest.current = props })
  useLayoutEffect(() => {
    if (!container.current) return
    const view = new EditorView({ parent: container.current, state: EditorState.create({ doc: props.value, extensions: [
      lineNumbers(), drawSelection(), highlightActiveLine(), bracketMatching(),
      m3nLanguage, syntaxHighlighting(defaultHighlightStyle),
      keymap.of(defaultKeymap),
      editingConfig.of(props.readOnly ? [] : editingExtensions(latest)),
      EditorView.contentAttributes.of({ 'aria-label': props.ariaLabel, 'aria-multiline': 'true', role: 'textbox', spellcheck: 'false', autocapitalize: 'off' }),
      readonlyConfig.of([EditorState.readOnly.of(Boolean(props.readOnly)), EditorView.editable.of(!props.readOnly)]),
      EditorView.updateListener.of(update => {
        if (update.docChanged) latest.current.onChange(update.state.doc.toString(), update.state.selection.main.head)
        if (update.selectionSet) latest.current.onSelect?.(update.state.selection.main.head)
      }),
      EditorView.domEventHandlers({
        blur: () => { latest.current.onBlur?.() },
        compositionstart: () => { latest.current.onCompositionStart?.() },
        compositionend: () => { latest.current.onCompositionEnd?.() },
      }),
    ] }) })
    viewRef.current = view
    const handle: SourceEditorHandle = {
      select(start, end = start, focus = false, options) {
        const length = view.state.doc.length
        view.dispatch({ selection: { anchor: Math.min(start, length), head: Math.min(end, length) }, effects: options?.scrollIntoView === false ? [] : EditorView.scrollIntoView(Math.min(start, length), { y: 'center' }) })
        if (focus) view.focus()
      },
      selection: () => view.state.selection.main.head,
    }
    const editorRef = props.editorRef
    if (editorRef) editorRef.current = handle
    return () => { view.destroy(); viewRef.current = null; if (editorRef) editorRef.current = null }
    // The view lives for this component's lifetime; updates go through transactions below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  useLayoutEffect(() => {
    const view = viewRef.current
    if (!view || view.state.doc.toString() === props.value) return
    view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: props.value } })
  }, [props.value])
  useLayoutEffect(() => {
    const view = viewRef.current
    if (!view) return
    view.dispatch({ effects: readonlyConfig.reconfigure([EditorState.readOnly.of(Boolean(props.readOnly)), EditorView.editable.of(!props.readOnly)]) })
    if (!props.readOnly && !editingEnabled.current) {
      view.dispatch({ effects: editingConfig.reconfigure(editingExtensions(latest)) })
      editingEnabled.current = true
    }
  }, [props.readOnly])
  useLayoutEffect(() => {
    const view = viewRef.current
    if (!view) return
    if (props.readOnly && !props.diagnostics?.length && !diagnosed.current) return
    diagnosed.current = true
    const diagnosedSource = view.state.doc.toString()
    view.dispatch(setDiagnostics(view.state, (props.diagnostics ?? []).filter(item => item.range).map(item => ({
      from: Math.min(item.range!.start, view.state.doc.length), to: Math.min(Math.max(item.range!.start, item.range!.end), view.state.doc.length),
      severity: item.severity, message: [formatScoreDiagnostic(item), ...(item.related ?? []).map(related => related.message)].join('\n'),
      actions: item.fixes?.map(fix => ({ name: fix.title, apply(view: EditorView) {
        if (view.state.readOnly || view.state.doc.toString() !== diagnosedSource) return
        view.dispatch({ changes: fix.edits.map(edit => ({ from: edit.start, to: edit.end, insert: edit.text })) })
      } })),
    }))))
  }, [props.diagnostics])
  return <div className="source-editor" ref={container} />
}
