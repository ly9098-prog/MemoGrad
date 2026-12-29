const recallFlip = getApp().getRecallFlip()
const readerTouch = require('./reader-touch')(recallFlip)
const formulaContent = require('../../utils/formula-content')
const { shouldAnimateReading } = require('../../utils/formula-reader-state')
const { prepareReadingLayout, readingViewport } = require('../../utils/formula-reading-layout')
const katex = require('../../utils/katex/katex.min')
const Parser = require('../../utils/mp-html-parser')
const LatexPlugin = require('../../utils/katex/index')
const { computeDisplayGraphUrl, computeGraphViewportRatio } = require('../../utils/formula-graph')
const { createRenderCache } = require('../../utils/formula-render-cache')
const cardRenderCache = createRenderCache(8, 512 * 1024)
let renderFailureVersion = 0

const RECITE_FRONT_BG_ROOT = '/subpackages/formulas/assets/folio/'
const RECITE_FRONT_BG_VARIANTS = {
  formula: 'celadon', key_conclusion: 'celadon', complexity: 'celadon',
  protocol_rule: 'celadon', comparison: 'celadon',
  definition: 'bamboo', confusable: 'bamboo', trap: 'bamboo',
  '公式': 'celadon', '高频结论': 'celadon', '算法复杂度': 'celadon',
  '协议字段/规则': 'celadon', '对比卡': 'celadon',
  '定义': 'bamboo', '易混概念': 'bamboo', '典型陷阱': 'bamboo',
  '易混': 'bamboo', '陷阱': 'bamboo', // 408 library's compact labels
}

// Metadata is not part of the math render cache. Derive the cover on every card
// update, but send it in the existing patch only when the variant changes.
function reciteFrontBackgroundPatch(card, data) {
  card = card || {}
  var rawType = String(card.study_card_type || '').trim() || String(card.studyCardType || '').trim()
  var type = (rawType || String(card.studyCardTypeLabel || '')).toLowerCase().replace(/\s+/g, '')
  var variant = Object.prototype.hasOwnProperty.call(RECITE_FRONT_BG_VARIANTS, type)
    ? RECITE_FRONT_BG_VARIANTS[type] : 'celadon'
  var src = RECITE_FRONT_BG_ROOT + 'bg-' + variant + '.jpg'
  return data.reciteFrontBgVariant === variant && data.reciteFrontBgSrc === src
    ? {} : { reciteFrontBgVariant: variant, reciteFrontBgSrc: src }
}

/**
 * Check whether a rich-text node tree contains any KaTeX error indicator.
 *
 * Detects:
 *  - style containing "color: red" (katex-mini error styling)
 *  - class containing "katex-error" or "katex-parse-error"
 *  - text content matching "KaTeX parse error"
 *  - data-error or data-error-type attribute (katex-mini extended output)
 */
function isKatexDiagnosticText(value) {
  return /KaTeX\s+parse\s+error|Expected\s+['"]?EOF|Undefined\s+control\s+sequence|ParseError/i.test(String(value || ''))
}

function readableFormulaSource(value) {
  var source = String(value || '')
    .replace(/^\s*\\displaystyle\s*/, '')
    .replace(/\\(?:text|textrm|textbf|textit|mathrm|operatorname)\s*\{([^{}]*)\}/g, '$1')
    .replace(/\\to\b/g, '→')
    .replace(/\\ne\b/g, '≠')
    .replace(/\\le\b/g, '≤')
    .replace(/\\ge\b/g, '≥')
    .replace(/\\infty\b/g, '∞')
    .replace(/\s+/g, ' ')
    .trim()
  return isKatexDiagnosticText(source) ? '' : source
}

function containsRenderError(nodes) {
  var found = false
  function walk(items) {
    if (found || !Array.isArray(items)) return
    for (var i = 0; i < items.length; i++) {
      var node = items[i] || {}
      var attrs = node.attrs || {}
      var style = attrs.style
      if (typeof style === 'string' && /(?:^|;)\s*color\s*:\s*red\b/i.test(style)) {
        found = true
        return
      }
      var className = String(attrs.class || '')
      if (/katex-error|katex-parse-error/i.test(className)) {
        found = true
        return
      }
      if (attrs['data-error'] !== undefined || attrs['data-error-type'] !== undefined) {
        found = true
        return
      }
      if (node.type === 'text' && isKatexDiagnosticText(node.text)) {
        found = true
        return
      }
      if (node.children) walk(node.children)
    }
  }
  walk(nodes)
  return found
}

/**
 * Walk a rich-text node tree and surgically replace only the individual
 * KaTeX error fragments (spans tagged with l="T" that contain error nodes)
 * with sanitized plain text.  Other formula fragments and Chinese prose
 * in the same tree are left untouched, so one broken formula never causes
 * an entire paragraph to degrade to plain text.
 */
function cleanFormulaErrorNodes(nodes) {
  if (!Array.isArray(nodes)) return nodes
  var result = []
  for (var i = 0; i < nodes.length; i++) {
    var node = nodes[i] || {}
    // Text node that IS the error message → drop it
    if (node.type === 'text' && isKatexDiagnosticText(node.text)) {
      continue
    }
    // A formula-span (l === 'T' from LatexPlugin) that contains
    // an error → replace the whole span with readable text.
    if (node.l === 'T' && node.children && containsRenderError(node.children)) {
      var cleaned = readableFormulaSource(node.latexSource)
      if (!cleaned) cleaned = extractReadableText(node)
      if (cleaned) result.push({ type: 'text', text: cleaned })
      continue
    }
    // Non-error node with children → recurse
    if (node.children && Array.isArray(node.children)) {
      var cleanedChildren = cleanFormulaErrorNodes(node.children)
      if (cleanedChildren !== node.children || containsRenderError(node.children)) {
        result.push(Object.assign({}, node, { children: cleanedChildren }))
      } else {
        result.push(node)
      }
    } else {
      result.push(node)
    }
  }
  return result
}

/**
 * Extract readable plain text from a rich-text node subtree, intended as
 * fallback for a single broken formula fragment.
 *
 * Returns a plain-text approximation that a reader can still understand even
 * when the original LaTeX was malformed:
 *  - \text{Hello}          → Hello
 *  - \operatorname{sgn}    → sgn
 *  - \frac{a}{b}           → a/b
 *  - \displaystyle         → (removed)
 *  - \sqrt{x}              → sqrt(x)
 *  - Other \command        → (removed, but its brace-delimited args kept)
 */
function extractReadableText(node) {
  var parts = []
  function walk(item) {
    if (!item) return
    if (item.type === 'text') {
      var text = String(item.text || '')
      if (isKatexDiagnosticText(text)) return
      // Phase 1: preserve content inside known container commands
      text = text
        .replace(/\\text\s*\{([^{}]*(?:\{[^{}]*\}[^{}]*)*)\}/g, function (_, inner) {
          // Recursively handle nested braces inside \text
          return walkNestedText(inner)
        })
        .replace(/\\operatorname\s*\{([^{}]*)\}/g, '$1')
        .replace(/\\textbf\s*\{([^{}]*)\}/g, '$1')
        .replace(/\\textit\s*\{([^{}]*)\}/g, '$1')
        .replace(/\\displaystyle\s*/g, '')
        .replace(/\\;\s*/g, ' ')
        .replace(/\\,\s*/g, ' ')
        .replace(/\\quad\s*/g, ' ')
        .replace(/\\qquad\s*/g, '  ')
      // Phase 2: convert common structures to readable approximations
      text = text
        .replace(/\\frac\s*\{([^{}]*)\}\s*\{([^{}]*)\}/g, '$1/$2')
        .replace(/\\sqrt\s*(?:\[([^\]]*)\])?\s*\{([^{}]*)\}/g, function (_, root, radicand) {
          return 'sqrt' + (root ? '[' + root + ']' : '') + '(' + radicand + ')'
        })
        .replace(/\\sum\s*(?:\{([^}]*)\})?\s*(?:\{([^}]*)\})?/g, 'sum')
        .replace(/\\int\s*(?:\{([^}]*)\})?\s*(?:\{([^}]*)\})?/g, 'int')
      // Phase 3: strip remaining LaTeX commands and braces
      text = text
        .replace(/\\[A-Za-z]+\s*/g, '')
        .replace(/[\{\}]+/g, '')
        .replace(/\s+/g, ' ')
        .trim()
      if (text) parts.push(text)
    }
    if (item.children && Array.isArray(item.children)) {
      item.children.forEach(walk)
    }
  }
  function walkNestedText(s) {
    // Handle one level of nesting inside \text{}
    return s.replace(/\\text\s*\{([^{}]*)\}/g, '$1')
  }
  walk(node)
  return parts.join(' ').replace(/\s+/g, ' ').trim()
}


function appendNodeStyle(node, declaration) {
  if (!node.attrs) node.attrs = {}
  var style = String(node.attrs.style || '')
  if (style && style.charAt(style.length - 1) !== ';') style += ';'
  node.attrs.style = style + declaration
}

function _xRepeat(count) {
  var out = ''
  for (var i = 0; i < count; i++) out += 'x'
  return out
}

function frontFacingFlipAngle(angle, isFlipped) {
  var current = Number(angle)
  if (!Number.isFinite(current)) current = 0
  return isFlipped ? current + 180 : current
}

/**
 * Keep KaTeX's radical SVG inside the natural width of the radicand.
 *
 * katex-mini draws square roots with a deliberately huge (400em) SVG and
 * relies on `.hide-tail { width:100%; overflow:hidden }` to clip the unused
 * tail. After mp-html converts that SVG to an <img>, native WeChat rich-text
 * can use the image's intrinsic 400em width during layout instead of honoring
 * the clip first. The result is the long horizontal bar seen after √(1+x).
 *
 * Giving the converted image an explicit 100% viewport makes the SVG crop
 * against the already-computed `.hide-tail` box, matching KaTeX's browser
 * layout without changing the formula source or other stretchy constructs.
 */
function stabilizeRadicalSvg(node, classes) {
  if (classes.indexOf('hide-tail') < 0) return

  // The radical SVG must not participate in intrinsic-width calculation.
  // KaTeX deliberately makes it 400em wide and clips it to the width of the
  // radicand. In WeChat rich-text an <img> is a replaced element, so even a
  // `width:100%` image can feed its 400em intrinsic width back into the
  // surrounding table-cell and make that 100% resolve to the whole formula.
  // Keep the clip wrapper in normal flow, but absolutely position the image
  // inside it. Then the sibling radicand alone determines the vlist width.
  appendNodeStyle(node, 'display:inline-block;width:100%;max-width:100%;overflow:hidden;box-sizing:border-box;')

  var children = Array.isArray(node.children) ? node.children : []
  for (var i = 0; i < children.length; i++) {
    var child = children[i] || {}
    var attrs = child.attrs || {}
    if (child.name === 'img' && /^data:image\/svg\+xml/i.test(String(attrs.src || ''))) {
      // Remove the 400em intrinsic width from the serialized SVG as a second
      // guard for rich-text implementations that still inspect image metadata
      // while laying out absolutely-positioned replaced elements. A small
      // finite intrinsic width is only a fallback; CSS still stretches the
      // image to the clipping wrapper's resolved width.
      attrs.src = String(attrs.src || '').replace(/width=["']400em["']/i, 'width="1em"')
      appendNodeStyle(child, 'position:absolute;left:0;top:0;display:block;width:100%;max-width:100%;height:100%;min-width:0;')
    }
  }
}

/**
 * Estimate the rendered visual width of an inline formula (in glyph units).
 *
 * The naive approach of collapsing every `\command` to a single glyph
 * underestimates wide constructs: `\frac{很长的分子}{更长的分母}` would collapse
 * to a couple of chars and be misclassified as "short", letting a genuinely
 * wide fraction spill outside the viewport. This estimator expands the
 * dominant wide constructs (`\frac`, `\sqrt`, limits-bearing `\sum/\int/\prod`)
 * using their braced content widths, then falls back to one glyph per command.
 */
function _estimateInlineWidth(source) {
  var s = String(source || '')
  // 文本类命令直接取花括号内容，按实际文本宽度估算
  s = s.replace(/\\(?:operatorname|mathrm|mathbf|mathit|text|textrm|textbf|textit)\s*\{([^{}]*)\}/g, '$1')
  // 分数：宽度 ≈ 分子/分母较宽者 + 分数条与间距开销（迭代展开嵌套分数）
  for (var i = 0; i < 4; i++) {
    s = s.replace(/\\frac\s*\{([^{}]*)\}\s*\{([^{}]*)\}/g, function (_, n, d) {
      return _xRepeat(Math.min(Math.max(n.length, d.length) + 2, 80))
    })
  }
  // 根号：宽度 ≈ 被开方内容 + 根号符
  s = s.replace(/\\sqrt\s*\{([^{}]*)\}/g, 'x$1')
  // 求和/积分/连乘带上下限：主符号 + 上下限较宽者
  s = s.replace(/\\(?:sum|int|prod|coprod|bigcup|bigcap)\b(?:\s*[\^_]\s*\{([^{}]*)\}){1,2}/g, function (_, lim) {
    return 'xx' + (lim || '')
  })
  // 其余命令按单字形计
  s = s.replace(/\\[A-Za-z]+\*?/g, 'x')
  s = s.replace(/[{}\s]/g, '')
  return s.length
}

/**
 * Only turn genuinely long inline formulae into horizontal scroll containers.
 *
 * On Android/WeChat, `overflow-x:auto` on every inline KaTeX wrapper can draw
 * the native scrollbar even when the formula does not overflow. Visually that
 * appears as a thick gray underline (for example under
 * `\forall x\in D_f,\ x\pm T\in D_f`). Short formulae therefore stay
 * `overflow:visible`; long/matrix-like formulae retain the containment fallback.
 */
function shouldScrollInlineFormula(node) {
  var source = String((node && node.latexSource) || '')
  if (!source) return false

  if (/\\begin\{(?:array|matrix|pmatrix|bmatrix|Bmatrix|vmatrix|Vmatrix|cases|aligned|alignedat|gathered)\}/.test(source)) {
    return true
  }

  return _estimateInlineWidth(source) > 34
}

function stabilizeFormulaTree(nodes) {
  function walk(items) {
    if (!Array.isArray(items)) return
    for (var i = 0; i < items.length; i++) {
      var node = items[i] || {}
      var className = node.attrs ? String(node.attrs.class || '') : ''
      var classes = className ? className.split(/\s+/) : []
      stabilizeRadicalSvg(node, classes)
      if (classes.indexOf('katex') >= 0) {
        appendNodeStyle(node, 'display:inline-block;width:auto;max-width:none;white-space:nowrap;')
      }
      if (classes.indexOf('katex-html') >= 0) {
        appendNodeStyle(node, 'display:inline-block;width:auto;white-space:nowrap;')
      }
      if (classes.indexOf('base') >= 0) {
        appendNodeStyle(node, 'width:auto;white-space:nowrap;')
      }
      if (node.children) walk(node.children)
    }
  }
  walk(nodes)
  return nodes
}

function stabilizeRichMathTree(nodes) {
  walkStabilize(nodes)
  return nodes
}

function hasDirectKatexChild(node) {
  var children = node && node.children
  if (!Array.isArray(children)) return false
  for (var i = 0; i < children.length; i++) {
    var child = children[i] || {}
    var className = child.attrs ? String(child.attrs.class || "") : ""
    if (className.split(/\s+/).indexOf("katex") >= 0) return true
  }
  return false
}

function walkStabilize(items) {
  if (!Array.isArray(items)) return
  for (var i = 0; i < items.length; i++) {
    var node = items[i] || {}
    var className = node.attrs ? String(node.attrs.class || "") : ""
    var classes = className ? className.split(/\s+/) : []
    stabilizeRadicalSvg(node, classes)
    stabilizeNodeStyles(node, classes)
    if (node.children) walkStabilize(node.children)
  }
}

function stabilizeNodeStyles(node, classes) {
  if (node.l === "T") {
    if (shouldScrollInlineFormula(node)) {
      appendNodeStyle(node, "display:inline-block;vertical-align:middle;white-space:nowrap;max-width:100%;overflow-x:auto;overflow-y:hidden;box-sizing:border-box;margin:0 3rpx;padding:5rpx 0 7rpx;")
    } else {
      appendNodeStyle(node, "display:inline-block;vertical-align:middle;white-space:nowrap;max-width:100%;overflow:visible;box-sizing:border-box;margin:0 3rpx;padding:0;")
    }
  } else if (hasDirectKatexChild(node)) {
    appendNodeStyle(node, "display:block;width:100%;max-width:100%;overflow-x:auto;overflow-y:hidden;box-sizing:border-box;white-space:nowrap;")
  }
  if (classes.indexOf("katex") >= 0) appendNodeStyle(node, "display:inline-block;width:auto;max-width:none;white-space:nowrap;font-size:1.12em;line-height:1.22;vertical-align:middle;")
  if (classes.indexOf("katex-html") >= 0) appendNodeStyle(node, "display:inline-block;width:auto;white-space:nowrap;")
  if (classes.indexOf("base") >= 0) appendNodeStyle(node, "width:auto;white-space:nowrap;")
}

function parseStaticHtmlNodes(html) {
  var host = {
    properties: {
      editable: false,
      containerStyle: '',
      mathLayout: '',
    },
    imgList: [],
    plugins: [],
  }
  return new Parser(host).parse(String(html || ''))
}

function renderFormulaNodes(latex) {
  var source = String(latex || '').trim()
  if (!source) return []
  try {
    // Do not feed KaTeX's private DOM objects directly to native <rich-text>.
    // renderToString + Parser produces only WeChat's supported node schema and
    // also normalizes KaTeX SVG fragments into renderable image nodes.
    var markup = katex.renderToString('\\displaystyle ' + source, {
      displayMode: false,
      output: 'html',
      throwOnError: true,
    })
    var nodes = stabilizeFormulaTree(parseStaticHtmlNodes(markup))
    if (Array.isArray(nodes) && nodes.length && !containsRenderError(nodes)) return nodes
  } catch (err) {
    console.warn('Formula render failed, falling back to source text', err)
  }
  renderFailureVersion++
  return [{ type: 'text', text: source }]
}

function parseRichNodes(html) {
  var source = String(html || '')
  if (!source) return []
  try {
    var host = {
      properties: {
        editable: false,
        containerStyle: '',
        mathLayout: '',
      },
      imgList: [],
      plugins: [new LatexPlugin()],
    }
    var nodes = stabilizeRichMathTree(new Parser(host).parse(source))
    // Post-process: detect and replace KaTeX error nodes that escaped the
    // per-formula try/catch (e.g. incomplete \text{... macros that katex-mini
    // renders as red-error spans instead of throwing). Replace each error
    // node's content with sanitized plain text so "KaTeX parse error" never
    // appears in the UI.
    // The usual valid tree needs one diagnostic scan, not recursive cloning.
    if (!containsRenderError(nodes)) return nodes
    renderFailureVersion++
    return cleanFormulaErrorNodes(nodes)
  } catch (err) {
    renderFailureVersion++
    console.warn('Formula prose render failed, falling back to plain text', err)
    return [{ type: 'text', text: stripHtmlFallbackTags(source) }]
  }
}

function stripHtmlFallbackTags(value) {
  var source = String(value || '')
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

// Keep plain indeterminate-form captions on one baseline. Any other math,
// markup or explicit LaTeX still uses the normal rich-text nodes.
function isRatioCaption(value) {
  return typeof value === 'string' && /(?:0\s*\/\s*0|∞\s*\/\s*∞)/.test(value) &&
    /^[\u4e00-\u9fff，。；、：（）\s0∞/]+$/.test(value)
}

function prepareFormulaBlocks(card) {
  return formulaContent.prepareFormulaBlocks(card).map(function (block) {
    return Object.assign({}, block, {
      inlineRatioLabel: isRatioCaption(block.label),
      inlineRatioNote: isRatioCaption(block.note),
      // The text in the formula block's upper-left corner is block.label, not
      // card.title. Render it through the same mixed prose/LaTeX pipeline used
      // by conditions and error tips so values such as "e^x展开" become KaTeX.
      labelNodes: parseRichNodes(formulaContent.normalizeMixedContent(block.label)),
      // block.note (the explainer text below each formula, e.g.
      // "y=x^n（n为正整数）与 y=x^{-n}（n为正整数）对比") contains mixed
      // Chinese prose and inline LaTeX. Render it through the same pipeline so
      // ^, _{}, \frac etc. are not shown as raw source.
      noteNodes: block.note
        ? parseRichNodes(formulaContent.normalizeMixedContent(block.note))
        : [],
      hasWideRows: block.readingRows.some(function (row) { return row.isScrollable }),
      readingRows: block.readingRows.map(function (row) {
        var items = row.lines.map(function (latex, index) {
          return { _key: row._key + '-' + index, mathNodes: renderFormulaNodes(latex) }
        })
        return Object.assign({}, row, {
          lineItems: items,
          // Keep horizontal scrolling available until native layout measures
          // whether this row actually overflows the viewport.
          canScrollX: true,
          fullLineItem: items.length === 1 ? items[0] : {
            _key: row._key + '-full', mathNodes: renderFormulaNodes(row.latex),
          },
        })
      }),
    })
  })
}

function prepareErrorTipRows(nodes) {
  const rows = []
  let current = []
  function finishRow() {
    if (current.length) rows.push({ _key: 'tip-' + rows.length, nodes: current })
    current = []
  }
  function append(node) {
    if (node.name === 'br') return finishRow()
    if (node.name === 'span' && !node.l && !Object.keys(node.attrs || {}).length && node.children) {
      node.children.forEach(append)
      return
    }
    if (node.type !== 'text') {
      current.push(node)
      return
    }
    node.text.split(/[；。\n]/).forEach((part, index) => {
      if (index) finishRow()
      const text = current.length ? part : part.trimStart().replace(/^易错[：:]\s*/, '')
      if (text.trim()) current.push({ ...node, text })
    })
  }
  for (const node of nodes) {
    if (node.attrs?.class === 'fc-structured-list is-bulleted' && node.children?.every(row => row.children)) {
      finishRow()
      for (const row of node.children) {
        current = row.children.filter(child => child.attrs?.class !== 'fc-structured-marker')
        finishRow()
      }
    } else append(node)
  }
  finishRow()
  return rows
}

function prepareContent(card) {
  var html = formulaContent.prepareContentHtml(card)
  const conditionPrefix = card.title + '适用的前提是'
  const conditions = html.conditionsHtml.startsWith(conditionPrefix)
    ? html.conditionsHtml.slice(conditionPrefix.length) || html.conditionsHtml : html.conditionsHtml
  return {
    titleNodes: parseRichNodes(formulaContent.normalizeMixedContent(card && card.title)),
    summaryLabel: /使用频率|必考|高频考点|考试地位/.test(card.summary) ? '地位' : '要点',
    summaryNodes: parseRichNodes(html.summaryHtml),
    conditionsNodes: parseRichNodes(conditions),
    symbolNotesNodes: parseRichNodes(html.symbolNotesHtml),
    secondaryNodes: parseRichNodes(html.secondaryHtml),
    errorTipRows: prepareErrorTipRows(parseRichNodes(html.errorTipsHtml)),
    examples: (html.examples || []).map(function (example, index) {
      return Object.assign({}, example, {
        _key: String(example.id || index) + '-' + index,
        questionNodes: parseRichNodes(example.questionHtml),
        solutionNodes: parseRichNodes(example.solutionHtml),
        answerNodes: parseRichNodes(example.answerHtml),
        errorTipNodes: parseRichNodes(example.errorTipHtml),
      })
    }),
  }
}


function prepareCardRender(card, renderKey) {
  // createRenderKey includes every content input; flags and viewport widths stay live.
  var prepared = cardRenderCache.get(renderKey)
  if (prepared === undefined) {
    var version = renderFailureVersion
    prepared = { formulaBlocks: prepareFormulaBlocks(card), content: prepareContent(card) }
    // Invalid non-JSON cards use a fallback key which is not content-unique.
    if (version === renderFailureVersion && renderKey.charAt(0) === '[') cardRenderCache.set(renderKey, prepared)
  }
  return {
    content: prepared.content,
    // Native width/scroll measurements belong to this mount, never the shared cache.
    formulaBlocks: prepared.formulaBlocks.map(function (block) {
      return Object.assign({}, block, { readingRows: block.readingRows.map(function (row) {
        return Object.assign({}, row, { lineItems: row.lineItems.map(function (item) {
          return Object.assign({}, item)
        }) })
      }) })
    }),
  }
}

Component({
  properties: {
    ordinal: { type: Number, value: 1 },
    statusDisabled: { type: Boolean, value: false },
    card: {
      type: Object,
      value: {},
      observer(nextCard, previousCard) {
        try {
          var renderKey = formulaContent.createRenderKey(nextCard)
          var idChanged = !nextCard || !previousCard || String(nextCard.id) !== String(previousCard.id)
          var patch = reciteFrontBackgroundPatch(nextCard, this.data)
          var frontFlipAngle = frontFacingFlipAngle(this.data.flipAngle, this.data.isFlipped)

          if (renderKey !== this.data.cardRenderKey) {
            this._flipGesture = null
            this._flipTapSuppressedUntil = 0
            patch.isFlipped = false
            patch.flipAngle = frontFlipAngle
            if (this.data.expandedBlock || this._readingOpening) this.finishFormulaReading()
            this.cancelFormulaGesture()
            this._readingLayouts = {}
            patch.cardRenderKey = renderKey
            var prepared = prepareCardRender(nextCard, renderKey)
            patch.formulaBlocks = prepared.formulaBlocks
            patch.content = prepared.content
            patch.expandedExamples = {}
            patch.answerToolsOpen = false
            patch.activeSection = this.firstSection(patch.formulaBlocks, patch.content, nextCard)
            this._sectionEpoch = (this._sectionEpoch || 0) + 1
          }

          this._syncGraphViewportRatio()

          if (idChanged) {
            this.cancelFormulaGesture()
            patch.isFlipped = false
            patch.flipAngle = frontFlipAngle
            patch.graphLoadError = false
            patch.graphLoaded = false
            patch.displayGraphUrl = ''
          }

          if (Object.keys(patch).length) {
            var shouldMeasureFormulaOverflow =
              Object.prototype.hasOwnProperty.call(patch, 'formulaBlocks')
            this.setData(patch, () => {
              if (patch.isFlipped === false) this.resetRecitationScroll()
              if (shouldMeasureFormulaOverflow) this.measureFormulaOverflow()
            })
          }
        } catch (e) {
          this.cancelFormulaGesture()
          console.error('[formula-card] observer error', e)
          // Fallback: set empty data so the component renders as plain text
          this.setData(Object.assign(reciteFrontBackgroundPatch(nextCard, this.data), {
            cardRenderKey: '',
            isFlipped: false,
            flipAngle: 0,
            formulaBlocks: [],
            content: {
              titleNodes: [],
              summaryNodes: [],
              conditionsNodes: [],
              symbolNotesNodes: [],
              secondaryNodes: [],
              errorTipRows: [],
              examples: [],
            },
          }))
        }
      },
    },
    recitationMode: {
      type: Boolean,
      value: false,
      observer() {
        this._sectionEpoch = (this._sectionEpoch || 0) + 1
        this._flipGesture = null
        this._flipTapSuppressedUntil = 0
        if (this.data.expandedBlock || this._readingOpening) this.finishFormulaReading()
        this.cancelFormulaGesture()
        this._readingLayouts = {}
        this.setData({ isFlipped: false, flipAngle: 0, answerToolsOpen: false })
        this.resetRecitationScroll()
      },
    },
    graphImageUrl: { type: String, value: '' },
    readingHeight: {
      type: Number,
      value: 0,
      observer() {
        this.measureFormulaOverflow()
      },
    },
    graphThumbnailUrl: { type: String, value: '' },
    graphViewportRatio: { type: Number, value: 75 },
  },

  data: {
    reciteFrontBgVariant: 'celadon',
    reciteFrontBgSrc: RECITE_FRONT_BG_ROOT + 'bg-celadon.jpg',
    activeSection: 'formula',
    answerToolsOpen: false,
    expandedExamples: {},
    isFlipped: false,
    flipAngle: 0,
    recitationScrollTop: 0,
    recitationScrollAnimated: false,
    expandedBlock: null,
    expandedVisible: false,
    expandedHeight: 0,
    expandedScrollHeight: 0,
    expandedHeaderHeight: 0,
    cardRenderKey: '',
    formulaBlocks: [],
    content: {
      titleNodes: [],
      summaryNodes: [],
      conditionsNodes: [],
      symbolNotesNodes: [],
      secondaryNodes: [],
      errorTipRows: [],
      examples: [],
    },
    graphLoadError: false,
    graphLoaded: false,
    // Progressive graph loading: show the small thumbnail immediately and
    // swap in the full-size image only after it finishes downloading.
    displayGraphUrl: '',
  },

  // Recompute the displayed graph URL whenever its inputs change. Component
  // observers run after the whole setData batch (card + graph URLs), unlike
  // property observers, so ordering between `card` and graphImageUrl is safe.
  observers: {
    'graphImageUrl, graphThumbnailUrl, graphLoaded': function () {
      this._refreshDisplayGraph()
    },
  },

  lifetimes: {
    detached() {
      this._sectionEpoch = (this._sectionEpoch || 0) + 1
      this._readingDetached = true
      this.cancelFormulaGesture()
      this._readingToken = (this._readingToken || 0) + 1
      this._formulaOverflowToken = (this._formulaOverflowToken || 0) + 1
      this._readingOpening = false
      this._readingLayouts = null
    },
    attached() {
      this._readingDetached = false
      this._syncGraphViewportRatio()
      if (!this.data.cardRenderKey && this.data.card) {
        var renderKey = formulaContent.createRenderKey(this.data.card)
        var prepared = prepareCardRender(this.data.card, renderKey)
        this.setData(Object.assign(reciteFrontBackgroundPatch(this.data.card, this.data), {
          cardRenderKey: renderKey,
          formulaBlocks: prepared.formulaBlocks,
          content: prepared.content,
        }), () => {
          this.measureFormulaOverflow()
        })
      }
    },
  },

  pageLifetimes: {
    show() {
      if (!this.data.expandedBlock) this._readingContainerClosing = false
    },
    hide() {
      this._sectionEpoch = (this._sectionEpoch || 0) + 1
      this.finishFormulaReading()
      this.cancelFormulaGesture()
    },
  },

  methods: {
    firstSection(blocks, content, card) {
      card = card || {}
      if (blocks.length || card.isFunctionGraph || card.is_function_graph || card.card_type === 'function_graph') return 'formula'
      if (content.summaryNodes.length || content.conditionsNodes.length || content.symbolNotesNodes.length || content.secondaryNodes.length) return 'memory'
      if (content.errorTipRows.length) return 'errors'
      return content.examples.length ? 'examples' : ''
    },

    toggleAnswerTools() {
      if (this.data.recitationMode && this.data.isFlipped) this.setData({ answerToolsOpen: !this.data.answerToolsOpen })
    },

    requestMasteryToggle() {
      if (!this.data.statusDisabled) this.triggerEvent('masterychange')
    },

    toggleExample(event) {
      const index = Number(event.currentTarget.dataset.index)
      if (!Number.isInteger(index) || !this.data.content.examples[index]) return
      this.setData({ expandedExamples: { ...this.data.expandedExamples, [index]: !this.data.expandedExamples[index] } })
    },

    onSectionTap(event) {
      const section = event.currentTarget.dataset.section
      const selectors = { formula: this.data.formulaBlocks.length ? '#fc-section-formula' : '#fc-section-graph', memory: '#fc-section-memory', errors: '#fc-section-errors', examples: '#fc-section-examples' }
      if (!selectors[section] || !this.createSelectorQuery) return
      const epoch = this._sectionEpoch = (this._sectionEpoch || 0) + 1
      const recite = this.data.recitationMode
      const cardId = this.data.card.id
      if (section !== this.data.activeSection) this.setData({ activeSection: section })
      // The heading starts at content offset zero in both scroll views. Measuring
      // it alongside the chapter cancels any in-flight scroll or fixed nav offset.
      const query = this.createSelectorQuery()
      query.select(selectors[section]).boundingClientRect()
      query.select(recite ? '.fc-flip-back-scroll .fc-header' : '.fc-browse-face .fc-header').boundingClientRect()
      query.exec(rects => {
        if (this._readingDetached || epoch !== this._sectionEpoch || !rects || !rects[0] || !rects[1]) return
        const top = rects[0].top - rects[1].top - 12
        if (!Number.isFinite(top)) return
        // A manual scroll does not change the bound scroll-top. Reissue the
        // same destination with a subpixel delta, without a visible reset.
        const target = Math.max(0, Math.round(top))
        const scrollTop = this._lastSectionTop === target ? target + 0.01 : target
        this._lastSectionTop = scrollTop
        if (!recite) {
          this.triggerEvent('sectionjump', { cardId, scrollTop })
        } else if (this.data.isFlipped) {
          this.setData({ recitationScrollAnimated: shouldAnimateReading(), recitationScrollTop: scrollTop })
        }
      })
    },

    resetRecitationScroll() {
      if (!this.data.recitationMode) return
      this.setData({ recitationScrollAnimated: false, recitationScrollTop: 1 }, () => {
        this.setData({ recitationScrollTop: 0 })
      })
    },
    toggleCardFlip() {
      if (!this.data.recitationMode || this.data.expandedBlock || this._readingOpening ||
          Date.now() < (this._flipTapSuppressedUntil || 0)) return
      this._sectionEpoch = (this._sectionEpoch || 0) + 1
      this.setData(recallFlip.nextFlipPatch(this.data))
    },
    onCardTouchStart: readerTouch.onCardTouchStart,
    onCardTouchMove: readerTouch.onCardTouchMove,
    onCardTouchEnd: readerTouch.onCardTouchEnd,
    onCardTouchCancel: readerTouch.onCardTouchCancel,
    cancelFormulaGesture() {
      if (!this._formulaTouchBlocksNavigation) return
      this._formulaTouchBlocksNavigation = false
      this.triggerEvent('formulaend', {}, { bubbles: true, composed: true })
    },
    measureFormulaOverflow() {
      if (!this.createSelectorQuery || !(this.data.formulaBlocks || []).length) return
      var token = this._formulaOverflowToken = (this._formulaOverflowToken || 0) + 1
      var renderKey = this.data.cardRenderKey
      var query = this.createSelectorQuery()
      query.selectAll('.fc-flip-stage .fc-formula-line-scroll').boundingClientRect()
      query.selectAll('.fc-flip-stage .fc-formula-line-scroll .fc-formula-rich').boundingClientRect()
      query.exec((rects) => {
        if (token !== this._formulaOverflowToken || renderKey !== this.data.cardRenderKey) return
        this.applyFormulaOverflowMeasurements(rects && rects[0], rects && rects[1])
      })
    },
    applyFormulaOverflowMeasurements(scrollRects, formulaRects) {
      var frames = Array.isArray(scrollRects) ? scrollRects : []
      var formulas = Array.isArray(formulaRects) ? formulaRects : []
      var expected = 0
      ;(this.data.formulaBlocks || []).forEach(function (block) {
        ;(block.readingRows || []).forEach(function (row) {
          expected += (row.lineItems || []).length
        })
      })
      if (!expected || frames.length < expected || formulas.length < expected) return
      for (var i = 0; i < expected; i++) {
        if (!(frames[i] && Number(frames[i].width) > 0 && formulas[i] && Number(formulas[i].width) > 0)) return
      }

      var cursor = 0
      var patch = {}
      ;(this.data.formulaBlocks || []).forEach(function (block, blockIndex) {
        var hasWideRows = false
        ;(block.readingRows || []).forEach(function (row, rowIndex) {
          var canScrollX = false
          ;(row.lineItems || []).forEach(function () {
            if (Number(formulas[cursor].width) > Number(frames[cursor].width) + 1) canScrollX = true
            cursor++
          })
          hasWideRows = hasWideRows || canScrollX
          var prefix = 'formulaBlocks[' + blockIndex + '].readingRows[' + rowIndex + ']'
          if (row.canScrollX !== canScrollX) patch[prefix + '.canScrollX'] = canScrollX
          if (row.isScrollable !== canScrollX) patch[prefix + '.isScrollable'] = canScrollX
        })
        if (block.hasWideRows !== hasWideRows) patch['formulaBlocks[' + blockIndex + '].hasWideRows'] = hasWideRows
      })
      if (Object.keys(patch).length) {
        this._readingLayouts = {}
        this.setData(patch)
      }
    },

    openFormulaReading(event) {
      var index = Number(event.currentTarget.dataset.index)
      var block = this.data.formulaBlocks[index]
      if (!Number.isInteger(index) || !block || this._readingOpening || this.data.expandedBlock ||
          this._readingContainerClosing || this._readingDetached) return
      var info = {}
      try { info = wx.getWindowInfo() } catch (_) {}
      var viewport = readingViewport(info)
      // The shared sheet adds a 28px grip above the original reading layout.
      viewport.maxHeight = Math.max(1, viewport.maxHeight - 28)
      var token = this._readingToken = (this._readingToken || 0) + 1
      this._readingOpening = true
      this.onFormulaTouchStart()
      var cache = this._readingLayouts && this._readingLayouts[index]
      var cacheKey = [viewport.width, viewport.maxHeight, viewport.bottomInset].join(':')
      var show = (measurements) => {
        if (token !== this._readingToken || !this._readingOpening) return
        var layout = cache && cache.source === block && cache.key === cacheKey
          ? cache.layout : prepareReadingLayout(block, measurements, viewport)
        this._readingLayouts = this._readingLayouts || {}
        this._readingLayouts[index] = { source: block, key: cacheKey, layout: layout }
        this._readingOpening = false
        // One update supplies final nodes, header and height before native entry.
        this.setData(Object.assign({}, layout, { expandedVisible: true }))
        this.triggerEvent('readingchange', { expanded: true })
      }
      if ((cache && cache.source === block && cache.key === cacheKey) || !this.createSelectorQuery) {
        show(null)
        return
      }
      var prefix = '.fc-formula-block-' + index
      var query = this.createSelectorQuery()
      query.selectAll(prefix + ' .fc-formula-rich').boundingClientRect()
      query.select(prefix + ' .fc-block-label').boundingClientRect()
      query.select(prefix + ' .fc-block-note').boundingClientRect()
      query.exec(show)
    },

    closeFormulaReading(event) {
      if (!this.data.expandedBlock && !this._readingOpening) return
      this._readingToken = (this._readingToken || 0) + 1
      this._readingOpening = false
      if (!this.data.expandedBlock) return this.onFormulaTouchEnd()
      this.setData({ expandedVisible: false })
      if (event && event.detail && event.detail.completed) this.onReadingClosed()
    },

    onReadingClosed() {
      if (this._readingDetached || this.data.expandedVisible) return
      this.finishFormulaReading()
    },

    onReadingAfterLeave() {
      if (this._readingDetached) return
      this.finishFormulaReading()
      this._readingContainerClosing = false
    },

    finishFormulaReading() {
      var wasVisible = Boolean(this.data.expandedBlock)
      this._readingToken = (this._readingToken || 0) + 1
      this._readingOpening = false
      if (wasVisible) {
        // Wait for native afterleave before allowing another Back interceptor.
        this._readingContainerClosing = true
        this.setData({ expandedBlock: null, expandedVisible: false })
        this.triggerEvent('readingchange', { expanded: false })
      }
      this.onFormulaTouchEnd()
    },

    containFormulaReading() {},

    // Keep the viewport ratio in sync with the card currently mounted. Called
    // from the card observer so switching cards (reader swipes between cards
    // with one persistent component instance) also swaps the ratio.
    _syncGraphViewportRatio() {
      const card = this.data.card || {}
      const ratio = computeGraphViewportRatio(
        card.graph_asset ? card.graph_asset.width : card.width,
        card.graph_asset ? card.graph_asset.height : card.height
      )
      if (ratio !== this.data.graphViewportRatio) {
        this.setData({ graphViewportRatio: ratio })
      }
    },

    previewGraph() {
      const url = this.data.graphImageUrl || this.data.displayGraphUrl
      if (url) wx.previewImage({ urls: [url] })
    },

    // Progressive load state machine (shared with the library page):
    // thumbnail shows immediately; a hidden off-screen <image> preloads the
    // master image and swaps in when its load event fires.
    _refreshDisplayGraph() {
      const sourceKey = [this.data.card && this.data.card.id, this.data.graphImageUrl, this.data.graphThumbnailUrl].join('|')
      if (sourceKey !== this._graphSourceKey) {
        this._graphSourceKey = sourceKey
        this.setData({ graphLoaded: false, graphLoadError: false,
          displayGraphUrl: computeDisplayGraphUrl(this.data.graphImageUrl, this.data.graphThumbnailUrl, false) })
        return
      }
      const next = computeDisplayGraphUrl(
        this.data.graphImageUrl,
        this.data.graphThumbnailUrl,
        this.data.graphLoaded
      )
      if (next !== this.data.displayGraphUrl) {
        this.setData({ displayGraphUrl: next })
      }
    },

    isCurrentGraphEvent(event, fullImage = false) {
      if (!event || !event.currentTarget) return true
      const dataset = event.currentTarget.dataset || {}
      const src = fullImage ? this.data.graphImageUrl : this.data.displayGraphUrl || this.data.graphImageUrl
      return String(dataset.cardId) === String(this.data.card && this.data.card.id) && dataset.src === src
    },

    onGraphLoad(event) {
      // Load event of whichever src is currently displayed (thumbnail or
      // master). The master is marked ready only by its own preloader.
      if (this.isCurrentGraphEvent(event)) this.setData({ graphLoadError: false })
    },

    onFullGraphLoad(event) {
      if (!this.isCurrentGraphEvent(event, true)) return
      this.setData({ graphLoadError: false, graphLoaded: true })
      this._refreshDisplayGraph()
    },

    onFullGraphError(event) {
      if (!this.isCurrentGraphEvent(event, true)) return
      // Master image failed to download — keep the thumbnail visible.
      this.setData({ graphLoaded: false })
    },

    onGraphError(event) {
      if (!this.isCurrentGraphEvent(event)) return
      // The actively displayed image failed (usually the thumbnail itself).
      // If we have not fallen back anywhere else, surface the error state.
      this.setData({ graphLoadError: true, graphLoaded: false })
    },

    onFormulaTouchStart(event) {
      if (event) {
        var scrollable = event.currentTarget && event.currentTarget.dataset
          ? event.currentTarget.dataset.scrollable : undefined
        if (scrollable !== true && scrollable !== 'true' && scrollable !== 1 && scrollable !== '1') return
      }
      if (this._formulaTouchBlocksNavigation) return
      this._formulaTouchBlocksNavigation = true
      this.triggerEvent('formulastart', {}, { bubbles: true, composed: true })
    },

    onFormulaTouchEnd() {
      this.cancelFormulaGesture()
    },
  },
})
