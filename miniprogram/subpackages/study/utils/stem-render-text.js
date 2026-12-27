var { formatInlineMathText, containsCode } = require('./stem-render-dependencies')
function _formatHtmlTextSegment(text) {
return String(text || '').split('\n').map(function (line) {
var escaped = line.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
if (/(```|[{};=]|\/\/)/.test(line)) return escaped.replace(/\t/g, '    ').replace(/ /g, '&nbsp;')
return escaped.replace(/ {2,}/g, function (spaces) { return ' ' + '&nbsp;'.repeat(spaces.length - 1) })
}).join('<br>')
}
var LATEX_DELIMITER_PAIR = /\\\[([\s\S]*?)\\\]|\\\(([\s\S]*?)\\\)/g
function _normalizeLatexDelimiters(text) {
if (!text) return ''
var source = String(text)
if (source.indexOf('\\') === -1) return source
// Imports and model output also use \(...\)/\[...\]; the bundled mp-html KaTeX
// plugin only consumes $...$/$$...$$, so normalize equivalent delimiters here.
return source.replace(LATEX_DELIMITER_PAIR, function (match, blockInner, inlineInner, offset, whole) {
var replacement = blockInner !== undefined ? '$$' + blockInner + '$$' : '$' + inlineInner + '$'
var before = offset > 0 ? whole.charAt(offset - 1) : ''
var end = offset + match.length
var after = end < whole.length ? whole.charAt(end) : ''
// Adjacent math spans would collapse into one $$ token and mp-html drops
// both formulas; separate the junction with a space.
var padBefore = before === '$'
var padAfter = after === '$' || (after === '\\' && /^\\[\(\[]/.test(whole.slice(end)))
return (padBefore ? ' ' : '') + replacement + (padAfter ? ' ' : '')
})
}
function _hasLatexDelimiters(text) {
if (!text) return false
var source = String(text)
return /\\\([\s\S]*?\\\)/.test(source) || /\\\[[\s\S]*?\\\]/.test(source)
}
function _stripHtmlTags(text) {
var source = String(text || '')
var output = ''
var cursor = 0
while (cursor < source.length) {
var start = source.indexOf('<', cursor)
if (start === -1) return output + source.slice(cursor)
var end = source.indexOf('>', start + 1)
if (end === -1) return output + source.slice(cursor)
if (end === start + 1) {
output += source.slice(cursor, end)
cursor = end
continue
}
output += source.slice(cursor, start)
cursor = end + 1
}
return output
}
function _decodeCanonicalEntity(name) {
var key = String(name || '').toLowerCase()
if (key === 'nbsp') return ' '
if (key === 'amp') return '&'
if (key === 'lt') return '<'
if (key === 'gt') return '>'
return ' '
}
function _escapeMathHtml(text) {
return String(text).replace(/&(?!(?:amp|lt|gt|quot|apos|nbsp|#\d+|#x[\da-f]+);)/gi, '&amp;')
.replace(/</g, '&lt;').replace(/>/g, '&gt;')
}
function _textToHtml(text) {
if (!text) return ''
var parts = _normalizeLatexDelimiters(text).split(/(\$\$[\s\S]*?\$\$|\$[^$\n]+?\$)/)
var out = parts.map(function (part, i) {
// mp-html decodes entities before its LaTeX hook. Escape formula bodies too:
// a comparison such as a<b must not become an HTML tag before KaTeX sees it.
if (i % 2 === 1) return _escapeMathHtml(part.replace(/\\(n|t|r)(?![a-zA-Z])/g, ' '))
return _formatHtmlTextSegment(part)
})
return '<p>' + out.join('') + '</p>'
}
function _toCanonicalForm(text) {
if (!text) return ''
var s = _stripHtmlTags(String(text)
.replace(/\r\n/g, '\n').replace(/\r/g, '\n')
)
.replace(/<br\s*\/?>/gi, '\n')
.replace(/&(nbsp|amp|lt|gt|#[a-zA-Z0-9]+|[a-zA-Z0-9]+);/gi, function (_, name) {
return _decodeCanonicalEntity(name)
})
.replace(/\$([^$\n]+?)\$/g, function(_, inner) {
var plain = formatInlineMathText(inner)
return /\\[a-zA-Z]+/.test(plain) ? '' : plain
})
.replace(/\s+/g, ' ')
.replace(/[，。、；：！？…—·"''""（）()【】《》<>]/g, function(ch) {
if ('，。、；：！？'.indexOf(ch) >= 0) return ' '
return ch
})
.trim()
return s
}
function _repairFalseNumberMarkerBreaks(text) {
if (!text) return text
var source = String(text).replace(/\r\n/g, '\n').replace(/\r/g, '\n')
source = source
.replace(/(\d)[ \t]*([~～])[ \t]*\n[ \t]*(\d)/g, '$1$2$3')
.replace(/(\d)[ \t]*\n[ \t]*([~～])[ \t]*(\d)/g, '$1$2$3')
.replace(/(\d)[ \t]*([~～])[ \t]*<br\s*\/?>[ \t]*(\d)/gi, '$1$2$3')
return source.replace(
/([A-Za-z_][A-Za-z0-9_]*)[ \t]*\n[ \t]*(\d+[)）])(?=[A-Za-z0-9_])/g,
'$1$2'
)
}
function _deduplicateRepeatedText(text) {
if (!text) return text
var normalized = String(text).replace(/\r\n/g, '\n').replace(/\r/g, '\n')
var stripped = normalized.trim()
var half = Math.floor(stripped.length / 2)
if (half > 0) {
var leftHalf = stripped.slice(0, half)
var rightHalf = stripped.slice(half)
if (_toCanonicalForm(leftHalf) === _toCanonicalForm(rightHalf) && _toCanonicalForm(leftHalf).trim()) {
return leftHalf.replace(/\n+$/, '').trim()
}
}
var paragraphs = stripped.split(/\n\n+/)
if (paragraphs.length >= 2) {
var result = []
for (var i = 0; i < paragraphs.length; i++) {
var current = paragraphs[i]
if (i > 0) {
var prev = paragraphs[i - 1]
var isCodeBlock = containsCode(current) || containsCode(prev)
if (isCodeBlock) {
if (current.trim() === prev.trim()) continue
} else {
if (_toCanonicalForm(current) === _toCanonicalForm(prev)) continue
}
}
result.push(current)
}
if (result.length >= 3) {
var firstPara = result[0].trim()
var lastPara = result[result.length - 1].trim()
if (!containsCode(firstPara) && !containsCode(lastPara)) {
if (_toCanonicalForm(firstPara) === _toCanonicalForm(lastPara) && _toCanonicalForm(firstPara)) {
result.pop()
}
}
}
return result.join('\n\n').trim()
}
return stripped
}
function _needsRichRender(text) {
if (!text) return false
var source = _normalizeLatexDelimiters(text)
return /(\$\$[\s\S]*?\$\$|\$[^$\n]+?\$)/.test(source) || /<\/?[a-z][\s\S]*>/i.test(text) || /\n/.test(text)
}
function _escapeRegExp(text) {
return String(text || '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}
function _toPlainInlineMathText(text) {
if (!text) return ''
var source = _repairFalseNumberMarkerBreaks(_normalizeLatexDelimiters(String(text)))
if (/\$\$[\s\S]*?\$\$/.test(source) || /<\/?[a-z][\s\S]*>/i.test(source)) return null
// Outside math delimiters OCR also emits multi-digit scripts such as `)_10`.
// Brace those digits before formatting, but keep TeX's one-token rule inside
// $...$ (`$x^10$` means x^1 followed by 0, not x^{10}).
source = source.split(/(\$[^$\n]+?\$)/).map(function (part, index) {
if (index % 2 === 1) return part
return part.replace(/([A-Za-z0-9)])([_^])(\d+)(?![A-Za-z0-9_])/g, '$1$2{$3}')
}).join('')
// Only flatten scripts if every character has a Unicode representation.
// Complex scripts (e.g. n^{1/2}, X_{ab}) must retain the KaTeX path.
var hasUnflattenableScript = false
var withoutScripts = source.replace(/[_^](?:\{([^{}\r\n]*)\}|([A-Za-z0-9]))/g, function (match) {
var converted = formatInlineMathText('x' + match).slice(1)
if (!converted || /[A-Za-z0-9_^{}\\]/.test(converted)) hasUnflattenableScript = true
return ''
})
if (hasUnflattenableScript || /[_^]/.test(withoutScripts)) return null
var plain = formatInlineMathText(source)
if (/\\[a-zA-Z]+|[_^{}$]/.test(plain)) return null
plain = plain.replace(/[ \t]+/g, ' ').replace(/\s+([，。！？；：,.!?;:])/g, '$1').trim()
return plain
}
function _toPlainSimpleInlineMathText(text) {
if (!text) return ''
var source = String(text)
if (/\$\$[\s\S]*?\$\$/.test(source) || /<\/?[a-z][\s\S]*>/i.test(source)) return null
if (!/\$[^$\n]+?\$/.test(source)) return null
var plain = source.replace(/\$([^$\n]+?)\$/g, function (_, inner) {
var value = formatInlineMathText(inner)
return /\\[a-zA-Z]+/.test(value) ? '$' + inner + '$' : value
})
return /\$[^$\n]+?\$/.test(plain) ? null : plain
}
// Format only standalone numeric scripts in prose. Whole-string math formatting
// also rewrites paths, hyphens and whitespace, so keep it confined to tokens.
function _formatSegmentInlineMathText(text) {
return String(text || '').replace(
/(`[^`\n]*`|https?:\/\/[^\s，。；！？]+|\$\$[\s\S]*?\$\$|\$[^$\n]+?\$|\\\[[\s\S]*?\\\]|\\\([\s\S]*?\\\))|(^|[^A-Za-z0-9_.\/\\])([A-Za-z](?:[_^](?:\{\d+\}|\d+))+)(?![A-Za-z0-9_\/\\]|\.[A-Za-z0-9])/g,
function (match, protectedSpan, prefix, script) {
if (protectedSpan) {
// Preserve literal code/URLs and leave unflattenable formulas for KaTeX.
if (/^`|^https?:\/\/|\\[a-zA-Z]|[_^]/.test(protectedSpan)) return protectedSpan
return _toPlainInlineMathText(protectedSpan) || protectedSpan
}
var normalized = script.replace(/([_^])(\d+)/g, '$1{$2}')
return prefix + formatInlineMathText(normalized)
})
}
function _buildRichTextNodes(text) {
var lines = String(text || '').split('\n')
var children = []
for (var i = 0; i < lines.length; i++) {
if (i > 0) children.push({ name: 'br', attrs: {} })
children.push({ type: 'text', text: lines[i] })
}
return [{ name: 'p', attrs: {}, children: children }]
}
module.exports = {
  _textToHtml,
  _escapeMathHtml,
  _normalizeLatexDelimiters,
  _hasLatexDelimiters,
  _repairFalseNumberMarkerBreaks,
  _deduplicateRepeatedText,
  _needsRichRender,
  _escapeRegExp,
  _toPlainInlineMathText,
  _toPlainSimpleInlineMathText,
  _buildRichTextNodes,
  _formatSegmentInlineMathText,
}
