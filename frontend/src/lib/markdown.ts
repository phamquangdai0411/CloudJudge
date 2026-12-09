// Minimal, safe Markdown for problem statements. It only builds React elements:
// raw HTML is never interpreted (it stays text) and links are not turned into anchors.
// Supported: ATX headings, paragraphs, - / 1. lists, GFM tables, fenced code, `code`, **bold**, *italic*.

export type Block =
  | { kind: 'heading'; level: number; text: string }
  | { kind: 'paragraph'; text: string }
  | { kind: 'code'; lang: string; text: string }
  | { kind: 'list'; ordered: boolean; items: string[] }
  | { kind: 'table'; head: string[]; rows: string[][] }

const fence = /^\s*```\s*([\w+-]*)\s*$/
const heading = /^(#{1,6})\s+(.*?)\s*#*\s*$/
const bullet = /^\s*[-*+]\s+(.*)$/
const ordered = /^\s*\d+[.)]\s+(.*)$/
const tableSeparator = /^\s*\|?\s*:?-{3,}:?\s*(\|\s*:?-{3,}:?\s*)*\|?\s*$/

function cells(line: string): string[] {
  const trimmed = line.trim().replace(/^\|/, '').replace(/\|$/, '')
  return trimmed.split('|').map((c) => c.trim())
}

export function parseMarkdown(source: string): Block[] {
  const lines = source.replace(/\r\n?/g, '\n').split('\n')
  const blocks: Block[] = []
  let i = 0
  const startsBlock = (line: string, next: string | undefined) =>
    fence.test(line) ||
    heading.test(line) ||
    bullet.test(line) ||
    ordered.test(line) ||
    (line.trim().startsWith('|') && next !== undefined && tableSeparator.test(next))
  while (i < lines.length) {
    const line = lines[i]
    if (!line.trim()) {
      i++
      continue
    }
    const f = fence.exec(line)
    if (f) {
      const body: string[] = []
      i++
      while (i < lines.length && !fence.test(lines[i])) body.push(lines[i++])
      i++ // closing fence (or end of input)
      blocks.push({ kind: 'code', lang: f[1], text: body.join('\n') })
      continue
    }
    const h = heading.exec(line)
    if (h) {
      blocks.push({ kind: 'heading', level: h[1].length, text: h[2] })
      i++
      continue
    }
    if (line.trim().startsWith('|') && i + 1 < lines.length && tableSeparator.test(lines[i + 1])) {
      const head = cells(line)
      const rows: string[][] = []
      i += 2
      while (i < lines.length && lines[i].trim().startsWith('|')) rows.push(cells(lines[i++]))
      blocks.push({ kind: 'table', head, rows })
      continue
    }
    if (bullet.test(line) || ordered.test(line)) {
      const isOrdered = ordered.test(line)
      const pattern = isOrdered ? ordered : bullet
      const items: string[] = []
      while (i < lines.length && pattern.test(lines[i])) items.push(pattern.exec(lines[i++])![1])
      blocks.push({ kind: 'list', ordered: isOrdered, items })
      continue
    }
    const text: string[] = [line.trim()]
    i++
    while (i < lines.length && lines[i].trim() && !startsBlock(lines[i], lines[i + 1])) text.push(lines[i++].trim())
    blocks.push({ kind: 'paragraph', text: text.join(' ') })
  }
  return blocks
}

