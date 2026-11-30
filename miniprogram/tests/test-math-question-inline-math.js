const assert = require('node:assert/strict')
const { test } = require('node:test')
const fixture = require('./render_regression/q2828_code_only_segments.json')

for (const scope of ['study', 'exam']) {
  const renderer = require(`../subpackages/${scope}/utils/stem-render`)
  let definition
  const previousComponent = global.Component
  try {
    global.Component = value => { definition = value }
    require(`../subpackages/${scope}/components/math-question/math-question`)
  } finally {
    if (previousComponent === undefined) delete global.Component
    else global.Component = previousComponent
  }
  const normalize = segments => definition.methods._normalizeSegments.call({
    _devWarn(message) { assert.fail(message) },
  }, segments)

  test(`${scope}: #2828 formats prose subscripts without changing code or source`, () => {
    const before = JSON.stringify(fixture.question)
    const model = renderer.buildRenderModel(fixture.question, null, { enableMathImage: false })
    assert.equal(model.mode, 'SEGMENTS')
    const modelBefore = JSON.stringify(model)
    const segments = normalize(model.segments)
    const prose = segments.find(segment => segment.type === 'text')
    assert.match(prose.text, /S₀、S₁、S₂、S₃ 和 t₂/)
    assert.match(prose.text, /I₁~I₄/)
    assert.equal(prose.needsRich, false)
    assert.equal(prose.html, '')
    assert.deepEqual(segments.filter(segment => segment.type === 'code').map(segment => segment.code),
      model.segments.filter(segment => segment.type === 'code').map(segment => segment.code))
    assert.equal(JSON.stringify(model), modelBefore)
    assert.equal(JSON.stringify(fixture.question), before)
  })

  test(`${scope}: simple math uses text while complex and explicit script formulas retain KaTeX`, () => {
    const segments = normalize([
      { type: 'text', text: '取值 $n$，满足 x^2 与 S_{12}。' },
      { type: 'text', text: '求 $\\frac{a}{b}$ 与 $S_0$。' },
      { type: 'text', text: '计算 \\(S_0\\) 与 \\[\\int x dx\\]。' },
    ])
    assert.equal(segments[0].text, '取值 n，满足 x² 与 S₁₂。')
    assert.equal(segments[0].needsRich, false)
    for (const segment of segments.slice(1)) {
      assert.equal(segment.needsRich, true)
      assert.match(segment.html, /\$/)
    }
    assert.match(segments[1].html, /\\frac\{a\}\{b\}/)
    assert.match(segments[1].html, /\$S_0\$/)
    assert.match(segments[2].html, /\$S_0\$/)
  })

  test(`${scope}: prose layout, visual segments and raw code remain intact`, () => {
    const code = '  int S_0 = 1;\n  printf("$S_0$\\n");'
    const input = [
      { type: 'text', text: '  第一行\n\n第二行  ' },
      { type: 'code', code },
      { type: 'image', url: 'https://example.com/question.webp' },
    ]
    const before = JSON.stringify(input)
    const segments = normalize(input)
    assert.equal(segments[0].text, input[0].text)
    assert.equal(segments[1].code, code)
    assert.equal(segments[2].url, input[2].url)
    assert.equal(JSON.stringify(input), before)
  })

  test(`${scope}: math formatting preserves surrounding prose and literal identifiers`, () => {
    const text = '  见 S_0、S_12、x^{23}，范围 1-4。\n\n' +
      '路径 /tmp/a-b、/tmp/q_2.json、C:\\tmp\\q_2，变量 user_id、q_2.json。\n' +
      '地址 https://example.com/q_2?x=S_0；代码 `S_0 + x^2`。  '
    const rendered = normalize([{ type: 'text', text }])[0]
    assert.equal(rendered.text, text.replace('S_0、S_12、x^{23}', 'S₀、S₁₂、x²³'))
    assert.equal(rendered.needsRich, true, 'multiline prose retains the rich-text layout path')
  })

  test(`${scope}: unsupported bare math is preserved while delimited math retains KaTeX`, () => {
    const text = 'S_{i/2}、x^{1/2}；$S_0$、$x^{1/2}$、$\\frac{a}{b}$ 与 S_2。'
    const rendered = normalize([{ type: 'text', text }])[0]
    assert.equal(rendered.text, text.replace('S_2。', 'S₂。'))
    assert.equal(rendered.needsRich, true)
    assert.match(rendered.html, /\$S_0\$/)
    assert.match(rendered.html, /\$\\frac\{a\}\{b\}\$/)
  })
}
