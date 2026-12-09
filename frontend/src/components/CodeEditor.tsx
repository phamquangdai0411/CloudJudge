import { useId, useMemo, useRef } from 'react'
import type { KeyboardEvent } from 'react'
import { tokenize } from '../lib/highlight'

// Lightweight code editor: a real <textarea> (label, form, undo, IME and screen readers keep working)
// layered over a highlighted, aria-hidden copy of the text, plus a line-number gutter.
// Tab indents; Esc then Tab leaves the editor so keyboard users are never trapped.
const INDENT = '    '

function insert(textarea: HTMLTextAreaElement, text: string, onChange: (v: string) => void, replaceStart?: number) {
  textarea.focus()
  if (replaceStart !== undefined) textarea.setSelectionRange(replaceStart, textarea.selectionEnd)
  // execCommand keeps the browser undo stack; fall back to a direct edit where it is unsupported.
  const ok = typeof document.execCommand === 'function' && document.execCommand('insertText', false, text)
  if (!ok) {
    const { selectionStart: s, selectionEnd: e, value } = textarea
    const next = value.slice(0, s) + text + value.slice(e)
    onChange(next)
    requestAnimationFrame(() => textarea.setSelectionRange(s + text.length, s + text.length))
  }
}

export function CodeEditor({ value, onChange, language, label = 'Trình soạn thảo mã nguồn' }: { value: string; onChange: (value: string) => void; language: string; label?: string }) {
  const id = useId()
  const area = useRef<HTMLTextAreaElement>(null)
  const pre = useRef<HTMLPreElement>(null)
  const gutter = useRef<HTMLDivElement>(null)
  const escaped = useRef(false)
  const tokens = useMemo(() => tokenize(value, language), [value, language])
  const lines = value.split('\n').length

  function sync() {
    const t = area.current
    if (!t) return
    if (pre.current) {
      pre.current.scrollTop = t.scrollTop
      pre.current.scrollLeft = t.scrollLeft
    }
    if (gutter.current) gutter.current.scrollTop = t.scrollTop
  }

  function onKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    const t = event.currentTarget
    if (event.key === 'Escape') {
      escaped.current = true
      return
    }
    if (event.key === 'Tab' && !escaped.current && !event.ctrlKey && !event.altKey && !event.metaKey) {
      event.preventDefault()
      const lineStart = t.value.lastIndexOf('\n', t.selectionStart - 1) + 1
      if (event.shiftKey) {
        const lead = /^ {1,4}|^\t/.exec(t.value.slice(lineStart))?.[0].length ?? 0
        if (lead) {
          const caret = t.selectionStart
          t.setSelectionRange(lineStart, lineStart + lead)
          insert(t, '', onChange)
          t.setSelectionRange(Math.max(lineStart, caret - lead), Math.max(lineStart, caret - lead))
        }
      } else insert(t, INDENT, onChange)
      return
    }
    escaped.current = false
    if (event.key === 'Enter' && !event.shiftKey && !event.ctrlKey && !event.metaKey && !event.nativeEvent.isComposing) {
      const lineStart = t.value.lastIndexOf('\n', t.selectionStart - 1) + 1
      const before = t.value.slice(lineStart, t.selectionStart)
      const indent = /^[ \t]*/.exec(before)?.[0] ?? ''
      const opens = language === 'python' ? /:\s*$/.test(before) : /[{(]\s*$/.test(before)
      event.preventDefault()
      insert(t, '\n' + indent + (opens ? INDENT : ''), onChange)
    }
  }

  return (
    <div>
      <label htmlFor={id} className="sr-only">
        {label}
      </label>
      <div className="editor">
        <div ref={gutter} className="editor-gutter" aria-hidden="true">
          {Array.from({ length: lines }, (_, i) => (
            <div key={i}>{i + 1}</div>
          ))}
        </div>
        <div className="editor-body">
          <pre ref={pre} className="editor-highlight" aria-hidden="true">
            <code>
              {tokens.map((token, i) => (
                <span key={i} className={`tok-${token.kind}`}>
                  {token.text}
                </span>
              ))}
              {'\n'}
            </code>
          </pre>
          <textarea
            ref={area}
            id={id}
            className="editor-input"
            value={value}
            onChange={(e) => onChange(e.target.value)}
            onScroll={sync}
            onKeyDown={onKeyDown}
            spellCheck={false}
            autoCapitalize="off"
            autoComplete="off"
            autoCorrect="off"
            wrap="off"
            required
            aria-describedby={id + '-hint'}
            placeholder={language === 'python' ? '# Viết lời giải Python ở đây' : '// Viết lời giải ở đây'}
          />
        </div>
      </div>
      <p id={id + '-hint'} className="mt-1.5 text-xs text-slate-300">
        Tab: thụt lề · Shift+Tab: bỏ thụt lề · Esc rồi Tab: rời trình soạn thảo
      </p>
    </div>
  )
}
