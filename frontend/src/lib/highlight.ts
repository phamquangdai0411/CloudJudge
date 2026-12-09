// Small lexical highlighter for the code editor overlay. It only classifies text spans;
// the result is rendered as React text, so nothing is ever interpreted as HTML.
export type TokenKind = 'plain' | 'keyword' | 'type' | 'string' | 'number' | 'comment' | 'preprocessor' | 'builtin'
export interface Token {
  kind: TokenKind
  text: string
}

const C_KEYWORDS = new Set(
  'auto break case const continue default do else enum extern for goto if inline register restrict return sizeof static struct switch typedef union volatile while true false nullptr NULL class namespace using template typename public private protected virtual override new delete this throw try catch operator friend constexpr noexcept static_cast dynamic_cast reinterpret_cast const_cast'.split(
    ' ',
  ),
)
const C_TYPES = new Set(
  'int long short char float double void bool signed unsigned size_t int64_t uint64_t int32_t uint32_t string vector map set pair std'.split(' '),
)
const C_BUILTINS = new Set('printf scanf puts getchar putchar cin cout cerr endl main'.split(' '))
const PY_KEYWORDS = new Set(
  'and as assert async await break class continue def del elif else except False finally for from global if import in is lambda None nonlocal not or pass raise return True try while with yield match case'.split(
    ' ',
  ),
)
const PY_BUILTINS = new Set(
  'print input int str float list dict set tuple range len map sum min max sorted abs open enumerate zip any all bool round reversed sys'.split(' '),
)

const C_RULES: [TokenKind, RegExp][] = [
  ['comment', /\/\/[^\n]*|\/\*[\s\S]*?(?:\*\/|$)/y],
  ['preprocessor', /#[ \t]*[a-z]+[^\n]*/y],
  ['string', /"(?:[^"\\\n]|\\.)*"?|'(?:[^'\\\n]|\\.)*'?/y],
  ['number', /\b(?:0[xX][\da-fA-F]+|\d+(?:\.\d+)?(?:[eE][+-]?\d+)?)[uUlLfF]*\b/y],
]
const PY_RULES: [TokenKind, RegExp][] = [
  ['comment', /#[^\n]*/y],
  ['string', /(?:[rRbBfFuU]{0,2})(?:"""[\s\S]*?(?:"""|$)|'''[\s\S]*?(?:'''|$)|"(?:[^"\\\n]|\\.)*"?|'(?:[^'\\\n]|\\.)*'?)/y],
  ['number', /\b(?:0[xXoObB][\da-fA-F_]+|\d[\d_]*(?:\.\d+)?(?:[eE][+-]?\d+)?j?)\b/y],
]
const WORD = /[A-Za-z_]\w*/y

export function tokenize(source: string, language: string): Token[] {
  const python = language === 'python'
  const rules = python ? PY_RULES : C_RULES
  const tokens: Token[] = []
  const push = (kind: TokenKind, text: string) => {
    const last = tokens[tokens.length - 1]
    if (last && last.kind === kind) last.text += text
    else tokens.push({ kind, text })
  }
  let i = 0
  outer: while (i < source.length) {
    for (const [kind, rule] of rules) {
      rule.lastIndex = i
      const m = rule.exec(source)
      if (m && m[0].length > 0) {
        // A '#' that is not at line start is not a preprocessor directive in C.
        if (kind === 'preprocessor' && !/(^|\n)[ \t]*$/.test(source.slice(Math.max(0, i - 80), i))) break
        push(kind, m[0])
        i += m[0].length
        continue outer
      }
    }
    WORD.lastIndex = i
    const w = WORD.exec(source)
    if (w) {
      const word = w[0]
      const kind: TokenKind = python
        ? PY_KEYWORDS.has(word)
          ? 'keyword'
          : PY_BUILTINS.has(word)
            ? 'builtin'
            : 'plain'
        : C_KEYWORDS.has(word)
          ? 'keyword'
          : C_TYPES.has(word)
            ? 'type'
            : C_BUILTINS.has(word)
              ? 'builtin'
              : 'plain'
      push(kind, word)
      i += word.length
      continue
    }
    push('plain', source[i])
    i++
  }
  return tokens
}
