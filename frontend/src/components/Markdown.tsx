import type { ReactNode } from 'react'
import { parseMarkdown } from '../lib/markdown'

// Safe statement rendering: React elements only (see lib/markdown.ts for the supported subset).
const inlinePattern = /(`[^`\n]+`|\*\*[^*\n]+\*\*|\*[^*\s][^*\n]*\*)/g

function renderInline(text: string): ReactNode[] {
  return text.split(inlinePattern).map((part, index) => {
    if (!part) return null
    if (part.startsWith('`') && part.endsWith('`') && part.length > 1)
      return <code key={index}>{part.slice(1, -1)}</code>
    if (part.startsWith('**') && part.endsWith('**') && part.length > 4)
      return <strong key={index}>{part.slice(2, -2)}</strong>
    if (part.startsWith('*') && part.endsWith('*') && part.length > 2)
      return <em key={index}>{part.slice(1, -1)}</em>
    return part
  })
}

/**
 * Renders a statement. A leading level-1 heading equal to the problem title is dropped
 * because the page already shows the title; heading levels are shifted below the page h1.
 */
export function Markdown({ source, title }: { source: string; title?: string }) {
  const blocks = parseMarkdown(source)
  const first = blocks[0]
  if (title && first?.kind === 'heading' && first.level === 1 && first.text.trim() === title.trim()) blocks.shift()
  return (
    <div className="markdown">
      {blocks.map((block, index) => {
        switch (block.kind) {
          case 'heading': {
            const Tag = block.level <= 1 ? 'h2' : block.level === 2 ? 'h3' : 'h4'
            return <Tag key={index}>{renderInline(block.text)}</Tag>
          }
          case 'paragraph':
            return <p key={index}>{renderInline(block.text)}</p>
          case 'code':
            return (
              <pre key={index} className="code-block">
                <code>{block.text}</code>
              </pre>
            )
          case 'list': {
            const Tag = block.ordered ? 'ol' : 'ul'
            return (
              <Tag key={index}>
                {block.items.map((item, n) => (
                  <li key={n}>{renderInline(item)}</li>
                ))}
              </Tag>
            )
          }
          case 'table':
            return (
              <div key={index} className="table-scroll" tabIndex={0} role="region" aria-label="Bảng trong đề bài">
                <table>
                  <thead>
                    <tr>
                      {block.head.map((cell, n) => (
                        <th key={n} scope="col">
                          {renderInline(cell)}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {block.rows.map((row, r) => (
                      <tr key={r}>
                        {block.head.map((_, n) => (
                          <td key={n}>{renderInline(row[n] ?? '')}</td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )
        }
      })}
    </div>
  )
}
