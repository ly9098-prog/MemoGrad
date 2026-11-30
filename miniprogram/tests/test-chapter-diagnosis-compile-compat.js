// Run: node miniprogram/tests/test-chapter-diagnosis-compile-compat.js [babelRoot]
// Reuse installed Babel tooling (or Admin's bundled Babel); no miniapp runtime dependency.
// Default: always test source behavior; skip compilation if tools are absent. Explicit args are strict.
const assert = require('assert')
const fs = require('fs')
const path = require('path')
const vm = require('vm')
const test = require('node:test')

const filename = path.resolve(__dirname, '../subpackages/study/practice/utils/chapter-practice-request.js')
const babelRoot = path.resolve(process.argv[2] || path.join(__dirname, '../../admin-frontend'))
const strictIntegration = process.argv.length > 2
function resolveTool(name, bundledName) {
  try { return require.resolve(name, { paths: [babelRoot] }) } catch (error) {
    if (error.code !== 'MODULE_NOT_FOUND') throw error
    if (bundledName) {
      try { return require.resolve(`next/dist/compiled/babel/${bundledName}`, { paths: [babelRoot] }) } catch (fallbackError) {
        if (fallbackError.code !== 'MODULE_NOT_FOUND') throw fallbackError
      }
    }
    const missing = new Error(`Optional Babel tool ${name} is unavailable under ${babelRoot}`)
    missing.code = 'CHAPTER_BABEL_UNAVAILABLE'
    throw missing
  }
}
function loadCompiler() {
  const babel = require(resolveTool('@babel/core'))
  const preset = resolveTool('@babel/preset-env', 'preset-env')
  const runtime = resolveTool('@babel/plugin-transform-runtime', 'plugin-transform-runtime')
  const commonjs = resolveTool('@babel/plugin-transform-modules-commonjs', 'plugin-transform-modules-commonjs')
  return {
    version: babel.version,
    compile(source) {
      return babel.transformSync(source, {
        filename, babelrc: false, configFile: false,
        presets: [[preset, {
          targets: { chrome: 53, ios: 8 }, modules: false,
          include: ['@babel/plugin-transform-computed-properties'],
        }]],
        plugins: [
          [runtime, { corejs: false, helpers: true, regenerator: true, version: '7.21.0' }],
          [commonjs, { importInterop: name => name.startsWith('@babel/runtime/helpers/') ? 'node' : 'babel' }],
        ],
      }).code
    },
  }
}

function load(code) {
  const module = { exports: {} }
  function runtime(name) {
    let file
    try { file = require.resolve(name, { paths: [babelRoot] }) } catch (error) {
      if (error.code !== 'MODULE_NOT_FOUND') throw error
      file = require.resolve(`next/dist/compiled/${name}`, { paths: [babelRoot] })
    }
    if (path.basename(file) === 'arrayWithHoles.js') throw Error('arrayWithHoles.js is unavailable')
    const child = { exports: {} }
    vm.runInNewContext(fs.readFileSync(file, 'utf8'), {
      module: child, exports: child.exports,
      require: dep => runtime(dep.startsWith('.')
        ? require.resolve(dep, { paths: [path.dirname(file)] }) : dep),
    }, { filename: file })
    return child.exports
  }
  vm.runInNewContext(code, { module, exports: module.exports, require: runtime }, { filename })
  return module.exports.requestChapterPractice
}
async function checkBehavior(code) {
  const request = load(code), calls = []
  const page = { _pageAlive: true, _visible: true, _questionsRequestSeq: 1,
    data: { selectedSubjectId: 301, selectedMode: 'sequential', count: 20 },
    _clearLaunchOverridesForManualConfig() {},
    _buildQuestionRequestParams() { return { knowledge_point_id: this._launchKnowledgePointId, count: this.data.count } },
  }
  const api = { async get(url, params) {
    calls.push({ url, params })
    if (url === '/study-hub/knowledge-diagnosis') return { subject_id: 301,
      primary_recommendation: { knowledge_point_id: 3010, route_params: { count: 12, include_descendants: 1 } } }
    return { questions: [{ id: 1 }] }
  } }
  const batch = await request(page, api)
  assert.strictEqual(batch.questions[0].id, 1)
  assert.strictEqual(calls.length, 2)
  assert.strictEqual(calls[0].params.subject_id, 301)
  assert.strictEqual(calls[1].params.knowledge_point_id, 3010)
  assert.strictEqual(calls[1].params.count, 12)
  const result = request(page, { get: async () => { throw Error('offline') } })
  await assert.rejects(result, error => error.practiceMessage === '章节推荐暂不可用，请重试')
}
test('chapter request source executes without UI or vendor helper dependencies', () =>
  checkBehavior(fs.readFileSync(filename, 'utf8')))
test('chapter request compiles for the WeChat runtime and preserves recommendation routing', async t => {
  let compiler
  try { compiler = loadCompiler() } catch (error) {
    if (strictIntegration || error.code !== 'CHAPTER_BABEL_UNAVAILABLE') throw error
    return t.skip(error.message)
  }
  await checkBehavior(compiler.compile(fs.readFileSync(filename, 'utf8')))
  t.diagnostic(`Babel ${compiler.version}`)
})
