# Graph settlement FIFO review evidence

2026-11-20. This file contains review evidence only. No application or test source was changed by the reviewer.

The reproduction loads the real Page definition and current WXS through the existing `knowledge-motion` fixture. Page `setData` feeds the WXS model and settlement handlers. `owner.callMethod` messages stay in their original FIFO queue; none are reordered. There is no API request, network, screenshot, production data, or wall-clock delay used to create the race. `advance(100)` only advances the fixture clock to simulate a finger pausing before release.

Observed snapshots after the initial epoch implementation:

- `miniprogram/subpackages/knowledge/knowledge-subject/index.js` SHA-256: `7d99edfca6a3df6b6d3b8129b51ff6c53456145d52baa18a54a49f07c556bec9`
- `miniprogram/subpackages/knowledge/knowledge-subject/graph-motion.wxs` SHA-256: `a0e9b4e4524e0d47850b53e8521c89d7f75ac86b33f180854f43204f58cd680b`

At those snapshots, the held second gesture preserved its view camera. The cancelled and normally released variants still rewound it. Their FIFO was `commitGraphMotion(gesture 1) -> completeGraphSettlement -> commitGraphMotion(gesture 2)`. Before delivery, `gesture=false` and `dirty=false` even though gesture 2 was unacknowledged. The callback advanced the model revision, so the queued gesture-2 commit was also rejected by the revision guard.

All three variants moved from `(-260.37099159, -248.296793272)` at the first flush to `(-230.37099159, -223.296793272)` during gesture 2. The failing variants returned to the former coordinates. The script reads the working tree at execution time, so later results may differ from this recorded snapshot. Exit 1 is the intended RED result while any preservation assertion fails.

Run from the repository root:

```bash
python3 - <<'PY' | node
from pathlib import Path
import re
text = Path('docs/debug/GRAPH_SETTLEMENT_FIFO_REVIEW_2026-11-20.md').read_text()
print(re.search(r'```javascript\n(.*?)\n```', text, re.S).group(1))
PY
```

```javascript
const assert = require('node:assert/strict')
const { motionFixture } = require('./miniprogram/tests/support/knowledge-motion')
const { buildKnowledgeGroups, summarizeGroups } = require('./miniprogram/subpackages/knowledge/knowledge-subject/tree-groups')
const { zoomCamera } = require('./miniprogram/subpackages/knowledge/knowledge-subject/graph-layout')
const copy = value => JSON.parse(JSON.stringify(value))
global.wx = { getStorageSync() {}, nextTick: cb => cb(), getWindowInfo: () => ({ windowWidth: 390 }) }
let definition
global.Page = value => { definition = value }
require('./miniprogram/subpackages/knowledge/knowledge-subject/index')
delete global.Page

async function run(mode) {
  const h = motionFixture({ camera: { x: -150, y: -160, scale: 1 } })
  const page = { ...definition, data: copy(definition.data), setData(patch, callback) {
    const oldToken = this.data.graphSettlementToken
    Object.assign(this.data, patch)
    if (patch.graphMotionState) h.sync(patch.graphMotionState)
    if ('graphSettlementToken' in patch) h.motion.flush(patch.graphSettlementToken, oldToken, h.owner)
    if (callback) callback.call(this)
  } }
  const drain = () => {
    let count = 0
    while (h.calls.length) {
      assert.ok(++count < 100, 'unexpected bridge loop')
      const call = h.calls.shift()
      page[call.name](call.args)
    }
  }
  page.onLoad({ subject_id: 10 })
  Object.assign(page, { _frame: h.rect, _camera: { x: -150, y: -160, scale: 1 }, _readyForViewWork: true })
  page.data.subject = { subject_id: 10, subject_name: '测试科目' }
  page._nodes = [ { knowledge_point_id: 100, name: 'A主题', status: 'good' },
    { knowledge_point_id: 101, parent_id: 100, name: 'A叶子', status: 'good' } ]
  page._groups = summarizeGroups(buildKnowledgeGroups(page._nodes, page.data.subject)).items
  page._buildNodeById(); page.applyView(); h.tick(); h.calls.length = 0

  h.motion.start(h.event([h.touch(200, 200)], 'touchstart'), h.owner)
  h.advance(16)
  h.motion.move(h.event([h.touch(150, 160)]), h.owner)
  h.motion.end(h.event([], 'touchend'), h.owner)
  for (let i = 0; i < 4; i++) h.tick()
  page.data.searchDraft = 'A'; page._indexSearchTransitionToken = 1
  const pending = page._commitSearchResult(null, 1, 'A', 'a', 0, 0, { preserveIndexAnchor: false })
  const atFlush = copy(h.state.camera)
  assert.deepEqual(h.calls.map(call => call.name), ['commitGraphMotion', 'completeGraphSettlement'])

  h.motion.start(h.event([h.touch(100, 100)], 'touchstart'), h.owner)
  h.motion.move(h.event([h.touch(130, 125)]), h.owner); h.tick()
  if (mode === 'cancelled') h.motion.end(h.event([], 'touchcancel'), h.owner)
  if (mode === 'released') { h.advance(100); h.motion.end(h.event([], 'touchend'), h.owner); h.tick() }
  const beforeAck = copy(h.state.camera)
  const flags = { gesture: !!h.state.gesture, dirty: !!h.state.dirty }
  const fifo = h.calls.map(call => call.name)
  drain(); await pending
  console.log(JSON.stringify({ mode, fifo, flags, atFlush, beforeAck, afterAck: copy(h.state.camera), jsCamera: page._camera }))
  try {
    assert.deepEqual(copy(h.state.camera), beforeAck, 'settlement must not rewind gesture 2')
    if (mode === 'held') assert.ok(h.state.gesture, 'gesture 2 must remain usable')
    if (mode !== 'held') {
      const expected = zoomCamera(beforeAck, 1.25, { x: h.rect.width / 2, y: h.rect.height / 2 }, h.rect)
      h.motion.control({ currentTarget: { dataset: { step: 1 } } }, h.owner)
      drain()
      for (const key of ['x', 'y', 'scale']) {
        assert.ok(Math.abs(h.state.camera[key] - expected[key]) < 1e-9,
          'zoom after settlement must also use gesture 2: ' + key)
      }
    }
    console.log('GREEN: ' + mode)
  } catch (error) {
    console.log('RED: ' + mode + ': ' + error.message)
    process.exitCode = 1
  }
}
;(async () => { for (const mode of ['held', 'cancelled', 'released']) await run(mode) })()
  .catch(error => { console.error(error); process.exitCode = 1 })
```

The protection boundary is the arrival of a scene model at WXS `sync`, rather than the earlier JS completion callback. A local epoch can be newer than the model's acknowledged epoch after its gesture ended and `publish` cleared `dirty`. Also check the queued commit across the model revision: preserving the view camera alone is insufficient if JS drops that commit and a later zoom/reset handler reads the old JS camera. Explicit camera-reset intent should be distinguishable from a preserving scene refresh; inactive models must still cancel motion. These are review constraints, not a claim that a particular implementation has already met them.

A separate in-memory experiment removed only `(state.gesture || state.dirty) &&` from the WXS source supplied to the fixture, without writing the application file. The cancelled/released variants then preserved the view camera, but the script's subsequent zoom check failed: JS still held gesture 1's camera after rejecting the queued gesture-2 commit. This verifies that dropping the activity predicate alone is insufficient.
