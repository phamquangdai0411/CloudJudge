import { expect, it } from 'vitest'
import { parseMarkdown } from './markdown'
import { tokenize } from './highlight'
import { formatKb, formatLimitMs, formatMs, formatScore } from './format'

it('parses the constructs used by the problem bank', () => {
  const blocks = parseMarkdown('# T\n\n## Đầu vào\nHai số\nnguyên.\n\n| a | b |\n|---|---|\n| 1 | 2 |\n\n```text\n12 18\n```\n- x\n- y')
  expect(blocks.map((b) => b.kind)).toEqual(['heading', 'heading', 'paragraph', 'table', 'code', 'list'])
  expect(blocks[2]).toEqual({ kind: 'paragraph', text: 'Hai số nguyên.' })
  expect(blocks[3]).toEqual({ kind: 'table', head: ['a', 'b'], rows: [['1', '2']] })
  expect(blocks[4]).toEqual({ kind: 'code', lang: 'text', text: '12 18' })
})

it('keeps raw HTML as paragraph text and tolerates an unclosed fence', () => {
  expect(parseMarkdown('<script>alert(1)</script>')).toEqual([{ kind: 'paragraph', text: '<script>alert(1)</script>' }])
  expect(parseMarkdown('```\nint x;')).toEqual([{ kind: 'code', lang: '', text: 'int x;' }])
})

it('highlights C/C++ and Python tokens without losing text', () => {
  const c = '#include <stdio.h>\nint main() { return 0; } // done'
  const tokens = tokenize(c, 'cpp')
  expect(tokens.map((t) => t.text).join('')).toBe(c)
  expect(tokens.find((t) => t.kind === 'preprocessor')?.text).toBe('#include <stdio.h>')
  expect(tokens.find((t) => t.kind === 'comment')?.text).toBe('// done')
  const py = 's = "#x"  # note\nprint(len(s))'
  const pyTokens = tokenize(py, 'python')
  expect(pyTokens.map((t) => t.text).join('')).toBe(py)
  expect(pyTokens.find((t) => t.kind === 'string')?.text).toBe('"#x"')
  expect(pyTokens.find((t) => t.kind === 'comment')?.text).toBe('# note')
})

it('formats API units and never turns missing values into zero', () => {
  expect(formatMs(null)).toBe('—')
  expect(formatMs(0)).toBe('0 ms')
  expect(formatKb(undefined)).toBe('—')
  expect(formatKb(512)).toBe('512 KiB')
  expect(formatKb(262144)).toBe('256 MiB')
  expect(formatLimitMs(1000)).toBe('1 giây')
  expect(formatLimitMs(1500)).toMatch(/1.500 ms/)
  expect(formatScore(null)).toBe('—')
})
