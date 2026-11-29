const fs = require('node:fs')
const path = require('node:path')
const { parse } = require('acorn')

function inspectPackageDependencies(source, filename, appConfig) {
  const packages = appConfig.subPackages || appConfig.subpackages || []
  const roots = packages.map(item => item.root.replace(/\/$/, ''))
  const owner = name => roots.find(root => name.startsWith(root + '/')) || ''
  const sourceOwner = owner(filename)
  const independent = packages.some(item => item.root === sourceOwner && item.independent)
  const errors = []
  const tree = parse(source, { ecmaVersion: 'latest', sourceType: 'module' })
  function checkDependency(specifier) {
    if (!specifier.startsWith('.') && !specifier.startsWith('/')) return
    const target = specifier.startsWith('/') ? path.posix.normalize(specifier.slice(1))
      : path.posix.join(path.posix.dirname(filename), specifier)
    const targetOwner = owner(target)
    if ((targetOwner && targetOwner !== sourceOwner) || (independent && !targetOwner)) {
      errors.push(`${filename}: forbidden package dependency ${specifier}`)
    }
  }
  function walk(node) {
    if (['ImportDeclaration', 'ExportNamedDeclaration', 'ExportAllDeclaration'].includes(node.type) && node.source) {
      checkDependency(node.source.value)
    }
    if (node.type === 'CallExpression' && node.callee.type === 'Identifier' &&
        node.callee.name === 'require' && node.arguments.length === 1 &&
        node.arguments[0].type === 'Literal' && typeof node.arguments[0].value === 'string') {
      checkDependency(node.arguments[0].value)
    }
    for (const value of Object.values(node)) {
      if (Array.isArray(value)) value.forEach(child => { if (child && child.type) walk(child) })
      else if (value && typeof value.type === 'string') walk(value)
    }
  }
  walk(tree)
  return errors
}

function checkPackageDependencies(root, appConfig, ignored) {
  const errors = []
  function walk(directory) {
    for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
      const filename = path.join(directory, entry.name)
      const relative = path.relative(root, filename).split(path.sep).join('/')
      if (ignored(relative)) continue
      if (entry.isDirectory()) walk(filename)
      else if (entry.isFile() && entry.name.endsWith('.js')) {
        errors.push(...inspectPackageDependencies(fs.readFileSync(filename, 'utf8'), relative, appConfig))
      }
    }
  }
  walk(root)
  return errors
}

module.exports = { inspectPackageDependencies, checkPackageDependencies }
