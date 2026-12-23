const assert = require('node:assert/strict')
const { test } = require('node:test')
const fs = require('node:fs')
const path = require('node:path')
const vm = require('node:vm')
const directory = path.resolve(__dirname, '../subpackages/study/practice/utils')

function fixture() {
  let user = '1'
  const values = new Map()
  const storage = { get: key => values.get(key), set: (key, value) => values.set(key, value), ownerFingerprint: () => user }
  const module = { exports: {} }
  vm.runInNewContext(fs.readFileSync(path.join(directory, 'setup-preferences.js'), 'utf8'), {
    module, require: () => storage,
  })
  const preferences = module.exports
  const createPage = (extra = {}) => ({
    data: { selectedSubjectId: 1, selectedSubjectName: '默认', selectedSubjectHasChildren: false,
      selectedMode: 'random', count: 5, guestMode: false, ...extra },
    setData(patch, callback) { Object.assign(this.data, patch); if (callback) callback() },
    _flattenSelectableSubjects: tree => tree,
    _updateComputedFields() { this.updated = true },
  })
  return { preferences, createPage, values, storage, user: value => { user = value } }
}
const tree = [{ subject_id: 1, display_name: '默认', has_children: false },
  { subject_id: 2, parent_subject_id: 1, display_name: '数据结构', has_children: false },
  { subject_id: 408, display_name: '408（全部）', has_children: true }]

test('manual subject, mode and count are restored on a new page with current catalog labels', () => {
  const f = fixture(), page = f.createPage()
  f.preferences.initialize(page)
  Object.assign(page.data, { selectedSubjectId: 2, selectedMode: 'smart', count: 20 })
  f.preferences.save(page)
  const next = f.createPage()
  f.preferences.initialize(next); f.preferences.restoreSubject(next, tree)
  assert.equal(next.data.selectedSubjectId, 2)
  assert.equal(next.data.selectedSubjectName, '数据结构')
  assert.equal(next.data.expandedSubjectId, 1)
  assert.equal(next.data.selectedMode, 'smart')
  assert.equal(next.data.count, 20)
  assert.equal(next.updated, true)
})

test('manual page adapter persists choices immediately even before starting a round', () => {
  const f = fixture(), page = f.createPage()
  f.preferences.initialize(page)
  const module = { exports: {} }
  vm.runInNewContext(fs.readFileSync(path.join(directory, 'practice-subject-page-adapter.js'), 'utf8'), {
    module, require: () => f.preferences,
  })
  let options
  module.exports._subjectSelectionController(page, {
    createSubjectSelectionController: value => { options = value; return {} },
  })
  options.setData({ selectedSubjectId: 2, selectedMode: 'sequential', count: 30 })
  const next = f.createPage()
  f.preferences.initialize(next); f.preferences.restoreSubject(next, tree)
  assert.equal(next.data.selectedSubjectId, 2)
  assert.equal(next.data.selectedMode, 'sequential')
  assert.equal(next.data.count, 30)
})

test('removed subjects fall back to catalog selection and parent scopes reject sequential mode', () => {
  const f = fixture(), page = f.createPage()
  f.preferences.initialize(page)
  Object.assign(page.data, { selectedSubjectId: 2, selectedMode: 'sequential', count: 10 })
  f.preferences.save(page)
  const next = f.createPage({ selectedSubjectId: 408, selectedSubjectHasChildren: true })
  f.preferences.initialize(next); f.preferences.restoreSubject(next, tree.filter(row => row.subject_id !== 2))
  assert.equal(next.data.selectedSubjectId, 408)
  assert.equal(next.data.selectedMode, 'random')
  assert.equal(next.data.count, 10)
})

test('guest and account preferences are independent and old pages cannot write after account changes', () => {
  const f = fixture(), page = f.createPage()
  f.preferences.initialize(page); page.data.count = 30; f.preferences.save(page)
  f.user('2')
  page.data.count = 10; f.preferences.save(page)
  const other = f.createPage(); f.preferences.initialize(other)
  assert.equal(other.data.count, 5)
  other.data.count = 20; f.preferences.save(other)
  const guest = f.createPage({ guestMode: true }); f.preferences.initialize(guest)
  guest.data.selectedMode = 'smart'; guest.data.count = 10; f.preferences.save(guest)
  const guestNext = f.createPage({ guestMode: true }); f.preferences.initialize(guestNext)
  assert.equal(guestNext.data.count, 10); assert.equal(guestNext.data.selectedMode, 'random')
  f.user('1')
  const original = f.createPage(); f.preferences.initialize(original)
  assert.equal(original.data.count, 30)
})

test('invalid stored values use defaults and scope restoration does not replay launch overrides', () => {
  const f = fixture()
  f.values.set('practice_setup_preferences_v1:user%3A1', { owner: 'user:1', subjectId: 2, mode: 'invalid', count: 999 })
  const page = f.createPage()
  page._launchQuestionIds = '77,88'
  f.preferences.initialize(page); f.preferences.restoreSubject(page, tree)
  assert.equal(page.data.selectedMode, 'random'); assert.equal(page.data.count, 5)
  assert.equal(page._launchQuestionIds, '77,88')
  assert.match(fs.readFileSync(path.join(directory, 'practice-subject-load-controller.js'), 'utf8'), /options.initDefaultSubject\(subjectTree\)[\s\S]*options.applyLaunchPreset\(subjectTree\)/)
})

test('setup reconciliation preserves a valid selection and drops stale recent subjects', () => {
  const f = fixture()
  const page = f.createPage({
    subjectsLoaded: true, subjectTree: tree, selectedSubjectId: 2,
    selectedSubjectName: '旧名称', selectedMode: 'smart',
    recentSubjects: [{ subject_id: 2 }, { subject_id: 999 }],
  })
  page._decorateRecentSubjects = values => values
  f.preferences.reconcileSubjects(page)
  assert.equal(page.data.selectedSubjectId, 2)
  assert.equal(page.data.selectedSubjectName, '数据结构')
  assert.equal(page.data.selectedMode, 'smart')
  assert.deepEqual(Array.from(page.data.recentSubjects, item => item.subject_id), [2])
  assert.equal(page.updated, true)
})

test('setup reconciliation uses known empty catalogs and leaves pending catalogs alone', () => {
  const f = fixture()
  for (const loaded of [true, false]) {
    const page = f.createPage({ subjectsLoaded: loaded, subjectTree: [] })
    let defaults = 0
    page.initDefaultSubject = value => { defaults++; assert.equal(value.length, 0) }
    f.preferences.reconcileSubjects(page)
    assert.equal(defaults, loaded ? 1 : 0)
  }
})
