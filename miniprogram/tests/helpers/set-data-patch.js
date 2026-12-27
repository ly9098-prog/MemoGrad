function applyDataPatch(data, patch) {
  for (const [path, value] of Object.entries(patch)) {
    const keys = path.replace(/\[(\d+)\]/g, '.$1').split('.')
    let target = data
    for (const key of keys.slice(0, -1)) target = target[key]
    target[keys.at(-1)] = value
  }
}

module.exports = { applyDataPatch }
