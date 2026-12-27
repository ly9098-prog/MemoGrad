const assert = require('node:assert/strict')
const { test } = require('node:test')
const { createBackNavigationController } = require('../subpackages/study/practice-result/utils/back-navigation-controller')

for (const route of ['pages/home/home', 'subpackages/knowledge/knowledge-subject/index',
  'subpackages/knowledge/knowledge-detail/index']) {
  for (const inStack of [true, false]) {
    test(`result returns to ${route} with stack=${inStack}`, () => {
      const calls = []
      const returnTo = '/' + route + (route.startsWith('subpackages/') ? '?subject_id=7&knowledge_point_id=8' : '')
      const result = { route: 'subpackages/study/practice-result/index' }
      const origin = { route, subjectId: 7, knowledgePointId: 8 }
      let locked = false
      const controller = createBackNavigationController({
        getNavigationLocked: () => locked, setNavigationLocked: value => { locked = value },
        getReturnTo: () => returnTo, getLaunchSource: () => 'knowledge_map',
        getLaunchSubjectId: () => 7,
        getCurrentPages: () => inStack ? [origin, { ...origin }, result] : [result],
        navigateBack: options => calls.push({ delta: options.delta }),
        redirectTo: options => calls.push(options.url),
        reLaunch: () => assert.fail('origin is available'),
      })
      controller.back()
      controller.back()
      assert.deepEqual(calls, inStack ? [{ delta: 1 }] : [returnTo])
    })
  }
}
