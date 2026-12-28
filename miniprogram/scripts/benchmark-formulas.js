// Offline real-module benchmark. No API responses are fetched or persisted.
const fs = require('node:fs')
const path = require('node:path')
const { execFileSync } = require('node:child_process')
const { createHash } = require('node:crypto')
const args = process.argv.slice(2)
const option = name => args[args.indexOf(name) + 1]
const baseline = args.includes('--baseline-dir') ? path.resolve(option('--baseline-dir')) : null

function flatten(value, prefix = '', result = {}) {
  for (const [key, item] of Object.entries(value)) {
    const name = prefix ? prefix + '.' + key : key
    if (item && typeof item === 'object') flatten(item, name, result)
    else result[name] = item
  }
  return result
}
function median(values) {
  const sorted = values.slice().sort((a, b) => a - b)
  return sorted[Math.floor(sorted.length / 2)]
}
function hashes(directory) {
  const names = ['library/index.js', 'reader/index.js', 'components/formula-card/index.js']
  return Object.fromEntries(names.map(name => [name, createHash('sha256').update(fs.readFileSync(path.join(directory, name))).digest('hex')]))
}
async function main() {
  if (args.includes('--worker')) {
    const metrics = await require('./performance/formulas-benchmark').run(option('--worker') === 'before' ? baseline : null)
    process.stdout.write(JSON.stringify(metrics))
    return
  }
  const runs = Math.min(9, Math.max(1, Number(option('--runs')) || 5))
  const samples = { before: [], after: [] }
  for (let i = 0; i < runs; i++) {
    for (const variant of baseline ? (i % 2 ? ['after', 'before'] : ['before', 'after']) : ['after']) {
      const command = [__filename, '--worker', variant, ...(baseline ? ['--baseline-dir', baseline] : [])]
      samples[variant].push(JSON.parse(execFileSync(process.execPath, command, { encoding: 'utf8', maxBuffer: 1024 * 1024 })))
    }
  }
  const keys = Object.keys(flatten(samples.after[0]))
  const comparison = Object.fromEntries(keys.map(key => {
    const after = median(samples.after.map(row => flatten(row)[key]))
    const before = baseline ? median(samples.before.map(row => flatten(row)[key])) : null
    return [key, { before, after, ratio: before == null || !after ? null : before / after }]
  }))
  const result = { environment: { node: process.version, platform: process.platform, architecture: process.arch, runs },
    scope: 'Offline Node: real renderers, mocked platform/network, preparation and JSON payloads; not WeChat end-to-end timings.',
    hashes: { ...(baseline ? { before: hashes(baseline) } : {}), after: hashes(path.resolve(__dirname, '../subpackages/formulas')) },
    comparison, samples }
  if (args.includes('--output')) fs.writeFileSync(option('--output'), JSON.stringify(result, null, 2) + '\n')
  console.log(JSON.stringify(comparison, null, 2))
}
main().catch(error => { console.error(error); process.exitCode = 1 })
