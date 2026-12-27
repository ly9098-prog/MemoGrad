const api = require('../../../utils/api')
const pageNavigation = require('../../../utils/page-navigation')
const { knowledgePracticeSync } = require('../../../utils/storage')
const STATUS_TEXT = require('../status-text')
const RELATION_PREFETCH_LIMIT = 8
const DETAIL_CACHE_LIMIT = 32
const RELATION_META = {
prerequisite: {
label: '前置知识',
icon: '/assets/icons/knowledge-subject/tree.png',
},
next: {
label: '后续知识',
icon: '/assets/icons/knowledge-subject/nodes.png',
},
related: {
label: '相关知识',
icon: '/assets/icons/knowledge-subject/relation.png',
},
}
Page({
data: {
loading: true,
error: '',
detail: null,
syllabusVersion: null,
relationItems: [],
relationCount: 0,
syllabusPath: [],
scoreText: '--',
scorePercent: null,
masteryTicks: Array.from({ length: 41 }, (_, index) => index * 2.5),
confidenceText: '--',
accuracyText: '--',
practiceDisabled: true,
practiceLaunching: false,
relationSwitching: false,
relationSwitchingId: 0,
},
onLoad(options) {
this._detailCache = Object.create(null)
this._detailRequests = Object.create(null)
this._switchToken = 0
this._prefetchToken = 0
this._pageHidden = false
this._returnRefreshTimer = null
this._practiceLaunchFeedbackTimer = null
this._practiceNavigationPending = false
this.knowledgePointId = Number(options && options.knowledge_point_id)
if (!this.knowledgePointId) {
this.setData({ loading: false, error: '知识点参数无效' })
return
}
this.loadDetail()
},
onShow() {
this._pageHidden = false
this._practiceNavigationPending = false
if (this._practiceLaunchFeedbackTimer) {
clearTimeout(this._practiceLaunchFeedbackTimer)
this._practiceLaunchFeedbackTimer = null
}
if (this.data.practiceLaunching) this.setData({ practiceLaunching: false })
if (!this._loadedOnce) return
this._prefetchToken += 1
this._loadToken = (this._loadToken || 0) + 1
this._detailCache = Object.create(null)
this._detailRequests = Object.create(null)
clearTimeout(this._returnRefreshTimer)
this._returnRefreshTimer = setTimeout(() => {
this._returnRefreshTimer = null
if (!this._unloaded) this.loadDetail(false, true)
}, 240)
},
onHide() {
this._pageHidden = true
this._prefetchToken += 1
this._switchToken += 1
if (this.data.relationSwitching) this.setData({ relationSwitching: false, relationSwitchingId: 0 })
},
onUnload() {
this._unloaded = true
this._switchToken += 1
this._prefetchToken += 1
if (this._returnRefreshTimer) clearTimeout(this._returnRefreshTimer)
if (this._practiceLaunchFeedbackTimer) clearTimeout(this._practiceLaunchFeedbackTimer)
this._practiceLaunchFeedbackTimer = null
this._practiceNavigationPending = false
},
_fetchDetail(id, force = false, background = false) {
const key = String(id)
const cache = this._detailCache
const requests = this._detailRequests
if (!force && cache[key]) return Promise.resolve(cache[key])
if (!force && requests[key]) return requests[key]
const request = api.get(`/knowledge-map/points/${id}`, undefined, { suppressNetworkToast: background }).then(
detail => {
// A forced refresh takes ownership from any older prefetch.
if (requests[key] === request) {
cache[key] = detail
const keys = Object.keys(cache)
if (keys.length > DETAIL_CACHE_LIMIT) {
const evictionKey = keys.find(item => item !== key && Number(item) !== this.knowledgePointId)
delete cache[evictionKey]
}
delete requests[key]
}
return detail
},
error => {
if (requests[key] === request) delete requests[key]
throw error
}
)
requests[key] = request
return request
},
_prefetchRelations(detail) {
const token = this._prefetchToken = (this._prefetchToken || 0) + 1
const candidates = detail.direct_children.concat(
  detail.prerequisites, detail.next_nodes, detail.related_nodes, detail.ancestors.slice(-1),
)
const ids = [...new Set(candidates.map(item => Number(item.knowledge_point_id)))]
  .filter(id => Number.isInteger(id) && id > 0 && id !== this.knowledgePointId && !this._detailCache[id])
  .slice(0, RELATION_PREFETCH_LIMIT)
this._prefetchQueue = ids
this._prefetchQueueToken = token
this._drainRelationPrefetch()
},
_drainRelationPrefetch() {
if (this._unloaded || this._pageHidden || this._prefetchQueueToken !== this._prefetchToken) return
while (this._prefetchQueue.length && (this._prefetchActive || 0) < 2) {
const id = this._prefetchQueue.shift()
this._prefetchActive = (this._prefetchActive || 0) + 1
this._fetchDetail(id, false, true).catch(() => {}).finally(() => {
this._prefetchActive -= 1
this._drainRelationPrefetch()
})
}
},
  _normalizeDetail(rawDetail) {
    var source = rawDetail || {}
    var directChildren = Array.isArray(source.direct_children) ? source.direct_children : []
    var descendantCount = Math.max(0, Number(source.descendant_count) || 0)
    var isParentNode = directChildren.length > 0 || descendantCount > 0
    var detail = this._buildDetailObject(source, directChildren, descendantCount, isParentNode)
    var relationItems = this._buildRelationItems(detail)
    var relationCount = detail.prerequisites.length + detail.next_nodes.length + detail.related_nodes.length
    var displayInfo = this._resolveDisplayInfo(detail, source, isParentNode)
    detail.display_status = displayInfo.displayStatus || "no_data"
    var practiceDisabled = this._resolvePracticeDisabled(detail, isParentNode)
    return this._buildDetailResult(detail, relationItems, relationCount, displayInfo, practiceDisabled)
  },

  _buildDetailObject(source, directChildren, descendantCount, isParentNode) {
    return Object.assign({}, source, {
      prerequisites: Array.isArray(source.prerequisites) ? source.prerequisites : [],
      next_nodes: Array.isArray(source.next_nodes) ? source.next_nodes : [],
      related_nodes: Array.isArray(source.related_nodes) ? source.related_nodes : [],
      ancestors: Array.isArray(source.ancestors) ? source.ancestors : [],
      direct_children: directChildren,
      recent_answers: Array.isArray(source.recent_answers) ? source.recent_answers : [],
      practice_route_params: source.practice_route_params || {},
      correct_count: Number(source.correct_count) || 0,
      wrong_count: Number(source.wrong_count) || 0,
      recent_wrong_count: Number(source.recent_wrong_count) || 0,
      attempt_count: Number(source.attempt_count) || 0,
      trainable_question_count: Number(source.trainable_question_count) || 0,
      descendant_count: descendantCount,
      subtree_trainable_knowledge_points: Math.max(0, Number(source.subtree_trainable_knowledge_points) || 0),
      subtree_reliable_knowledge_points: Math.max(0, Number(source.subtree_reliable_knowledge_points) || 0),
      subtree_weak_knowledge_points: Math.max(0, Number(source.subtree_weak_knowledge_points) || 0),
      subtree_coverage_ratio: Math.max(0, Number(source.subtree_coverage_ratio) || 0),
      is_parent_node: isParentNode,
    })
  },

  _resolveDisplayInfo(detail, source, isParentNode) {
    var displayMastery = isParentNode ? source.subtree_mastery_score : source.mastery_score
    var displayConfidence = isParentNode ? source.subtree_confidence : source.confidence
    var displayStatus = isParentNode ? (source.subtree_status || source.status) : source.status
    var coverageText = isParentNode
      ? Math.round(Math.min(1, detail.subtree_coverage_ratio) * 100) + "%"
      : (detail.accuracy == null ? "--" : Math.round((Number(detail.accuracy) || 0) * 100) + "%")
    return { displayMastery: displayMastery, displayConfidence: displayConfidence, displayStatus: displayStatus, coverageText: coverageText }
  },

  _resolvePracticeDisabled(detail, isParentNode) {
    var practiceTrainable = isParentNode ? detail.subtree_trainable_knowledge_points : detail.trainable_question_count
    return !detail.practice_route_params.subject_id || !detail.practice_route_params.knowledge_point_id || practiceTrainable <= 0
  },

  _buildDetailResult(detail, relationItems, relationCount, displayInfo, practiceDisabled) {
    const description = String(detail.description || '').trim()
    const syllabusMatch = description.match(/^408考纲节点[：:]\s*([^\r\n]+)$/)
    const syllabusPath = syllabusMatch
      ? syllabusMatch[1].replace(/。$/, '').split(/\s*>\s*/).map(label => label.trim()).filter(Boolean)
      : []
    const score = displayInfo.displayMastery == null
      ? null
      : Math.max(0, Math.min(100, Math.round(Number(displayInfo.displayMastery) || 0)))
    return {
      detail,
      syllabusPath,
      syllabusVersion: detail.syllabus_version || null,
      parentPoint: detail.ancestors[detail.ancestors.length - 1] || null,
      relationItems,
      relationCount,
      statusText: STATUS_TEXT[detail.display_status] || '',
      scorePercent: score,
      scoreText: score == null ? '--' : score + '%',
      confidenceText: Math.round((Number(displayInfo.displayConfidence) || 0) * 100) + "%",
      accuracyText: displayInfo.coverageText, practiceDisabled: practiceDisabled,
    }
  },
_buildRelationItems(detail) {
const groups = [
{ key: 'prerequisites', type: 'prerequisite' },
{ key: 'next_nodes', type: 'next' },
{ key: 'related_nodes', type: 'related' },
]
const seen = Object.create(null)
const items = []
groups.forEach(group => {
const meta = RELATION_META[group.type]
detail[group.key].forEach(item => {
const id = Number(item.knowledge_point_id)
if (!id || id === this.knowledgePointId || seen[id]) return
seen[id] = true
items.push({
...item,
knowledge_point_id: id,
relation_type: group.type,
relation_label: meta.label,
relation_icon: meta.icon,
})
})
})
return items
},
_applyDetail(rawDetail, extraData) {
const viewData = this._normalizeDetail(rawDetail)
this._loadedOnce = true
this.setData({
loading: false,
error: '',
...viewData,
...(extraData || {}),
}, () => {
if (!this._unloaded && Number(viewData.detail.knowledge_point_id) === this.knowledgePointId) this._prefetchRelations(viewData.detail)
})
},
async loadDetail(showLoading = true, force = false) {
const requestedId = this.knowledgePointId
const loadToken = this._loadToken = (this._loadToken || 0) + 1
const isStale = () => this._unloaded || this.knowledgePointId !== requestedId || loadToken !== this._loadToken
if (showLoading) this.setData({ loading: true, error: '' })
try {
const detail = await this._fetchDetail(requestedId, force)
if (isStale()) return
this._applyDetail(detail)
} catch (error) {
if (isStale()) return
if (showLoading) {
this.setData({ loading: false, error: api.getErrorMessage(error) })
}
}
},
startPractice(event) {
const d = this.data.detail
const p = d && d.practice_route_params
if (this._practiceNavigationPending || this.data.practiceLaunching) return
const trainableCount = d && d.is_parent_node
? Number(d.subtree_trainable_knowledge_points)
: Number(d && d.trainable_question_count)
if (!p || !p.subject_id || !p.knowledge_point_id || trainableCount <= 0) {
wx.showToast({ title: d && d.is_parent_node ? '当前章节暂无可练题目' : '当前知识点暂无可练题目', icon: 'none' })
return
}
const returnTo = encodeURIComponent(`/subpackages/knowledge/knowledge-detail/index?knowledge_point_id=${this.knowledgePointId}`)
const subjectName = encodeURIComponent(String(d.subject_name || '专项练习'))
const includeDescendants = Number(p.include_descendants || 0) === 1 || Boolean(d.is_parent_node)
knowledgePracticeSync.setBaseline(Number(p.subject_id) || 0, Number(p.knowledge_point_id) || 0, Number(d.attempt_count) || 0)
const url = `/subpackages/study/practice/practice?subject_id=${p.subject_id}&subject_name=${subjectName}&mode=random&count=${p.count || 10}&knowledge_point_id=${p.knowledge_point_id}&include_descendants=${includeDescendants ? 1 : 0}&include_children=1&allow_repeat=1&autostart=1&direct=1&source=knowledge_map&return_to=${returnTo}`
this._practiceNavigationPending = true
if (this._practiceLaunchFeedbackTimer) clearTimeout(this._practiceLaunchFeedbackTimer)
this._practiceLaunchFeedbackTimer = setTimeout(() => {
this._practiceLaunchFeedbackTimer = null
if (!this._unloaded && this._practiceNavigationPending) this.setData({ practiceLaunching: true })
}, 140)
pageNavigation.open(this, event, url, {
motionTitle: d.is_parent_node ? '章节练习' : '专项练习',
isCurrent: () => !this._unloaded && !this._pageHidden,
success: () => {
if (this._practiceLaunchFeedbackTimer) {
clearTimeout(this._practiceLaunchFeedbackTimer)
this._practiceLaunchFeedbackTimer = null
}
},
fail: () => {
if (this._practiceLaunchFeedbackTimer) {
clearTimeout(this._practiceLaunchFeedbackTimer)
this._practiceLaunchFeedbackTimer = null
}
this._practiceNavigationPending = false
if (!this._unloaded && this.data.practiceLaunching) this.setData({ practiceLaunching: false })
wx.showToast({ title: '练习页打开失败，请重试', icon: 'none' })
},
})
},
prefetchRelation(event) {
const id = Number(event.currentTarget.dataset.id)
if (!id || id === this.knowledgePointId || this._unloaded || this._pageHidden) return
this._fetchDetail(id, false, true).catch(() => {})
},
openRelation(event) {
const id = Number(event.currentTarget.dataset.id)
if (!Number.isInteger(id) || id <= 0 || id === this.knowledgePointId || this.data.relationSwitching || this._unloaded || this._pageHidden) return
const token = ++this._switchToken
this._prefetchToken = (this._prefetchToken || 0) + 1
const publish = detail => {
if (this._unloaded || token !== this._switchToken) return
this.knowledgePointId = id
this._applyDetail(detail, {
relationSwitching: false,
relationSwitchingId: 0,
})
wx.pageScrollTo({ scrollTop: 0, duration: 0 })
}
const cached = this._detailCache[String(id)]
if (cached) {
publish(cached)
return
}
this.setData({ relationSwitching: true, relationSwitchingId: id })
this._fetchDetail(id).then(publish).catch(error => {
if (this._unloaded || token !== this._switchToken) return
this.setData({ relationSwitching: false, relationSwitchingId: 0 })
wx.showToast({ title: api.getErrorMessage(error) || '知识点加载失败', icon: 'none' })
})
},
retry() {
this.loadDetail(true, true)
},
})
