const assert = require('node:assert/strict')
const { test } = require('node:test')

const cache = new Map()
let definition
global.Component = value => { definition = value }
global.wx = {
  getWindowInfo: () => ({ windowWidth: 390 }),
  getDeviceInfo: () => ({ system: 'iOS' }),
  getStorageSync: key => cache.get(key),
  setStorageSync: (key, value) => cache.set(key, value),
}
const api = require('../utils/api')
const home = require('../pages/home/home.json')
require('..' + home.usingComponents['daily-formula'])

const card = { id: 1, title: '两个重要极限', formula_blocks: [
  { latex: '\\lim_{x \\to 0} \\frac{\\sin x}{x} = 1' },
  { latex: '\\lim_{x \\to \\infty}(1+1/x)^x=e' },
] }

function mount(day = '2026-12-22') {
  const instance = {
    ...definition.methods,
    data: { ...definition.data, day },
    setData(patch, callback) {
      Object.assign(this.data, patch)
      if (callback) callback()
    },
    createSelectorQuery() {
      return {
        select: () => ({ boundingClientRect() {} }),
        exec: callback => callback([{ width: 310 }, { width: instance.lineWidth || 310 }]),
      }
    },
  }
  definition.lifetimes.attached.call(instance)
  return instance
}

test('home loads an anonymous formula asynchronously, renders native math and opens that exact card', async () => {
  cache.clear()
  assert.equal(home.componentPlaceholder['daily-formula'], 'view')
  const requests = []
  api.request = async (...args) => { requests.push(args); return card }
  const instance = mount()
  await instance.loadDailyFormula()
  assert.deepEqual(requests, [['GET', '/formulas/random/next', {
    library_type: 'formula', study_card_type: 'formula',
  }, { auth: 'none', suppressNetworkToast: true }]])
  assert.match(JSON.stringify(instance.data.preview.mathNodes), /mfrac/)
  assert.equal(instance.data.wide, false)
  instance.lineWidth = 540
  definition.pageLifetimes.resize.call(instance)
  assert.equal(instance.data.wide, true)
  const destinations = []
  wx.navigateTo = ({ url }) => destinations.push(url)
  instance.startRecitation()
  instance.startRecitation()
  assert.deepEqual(destinations, ['/subpackages/formulas/reader/index?id=1&mode=recite'])

  const restored = mount()
  assert.deepEqual(restored.data.preview, instance.data.preview)
  assert.equal(requests.length, 1)
  assert.deepEqual(Object.keys([...cache.values()][0]).sort(), ['day', 'id', 'latex', 'title'])
  restored.data.day = '2026-12-23'
  await restored[definition.properties.day.observer]()
  assert.equal(requests[1][2].exclude_ids, '1')
})

test('failed requests can retry and prose-only cards get one alternate', async () => {
  cache.clear()
  api.request = async () => { throw new Error('offline') }
  const instance = mount()
  await instance.loadDailyFormula()
  assert.equal(instance.data.failed, true)
  const requests = []
  api.request = async (method, url, params) => {
    requests.push(params)
    return requests.length === 1 ? { id: 4, title: '定义', formula_blocks: [] } : card
  }
  await instance.loadDailyFormula()
  assert.equal(requests[1].exclude_ids, '4')
  assert.equal(instance.data.preview.id, 1)
  assert.equal(instance.data.failed, false)
})

test('a late response from yesterday or a detached home cannot overwrite the visible day or cache', async () => {
  cache.clear()
  let resolve
  api.request = () => new Promise(done => { resolve = done })
  const instance = mount()
  const yesterday = resolve
  instance.data.day = '2026-12-23'
  const today = instance.loadDailyFormula()
  resolve(card)
  await today
  yesterday({ ...card, id: 2 })
  await Promise.resolve()
  assert.equal(instance.data.preview.id, 1)
  const removed = mount('2026-12-24')
  definition.lifetimes.detached.call(removed)
  resolve({ ...card, id: 3 })
  await Promise.resolve()
  assert.equal(removed.data.preview, null)
  assert.equal([...cache.values()][0].id, 1)
})
