const EXPAND_MS = 280
const COLLAPSE_MS = 220
const FRAME_MS = 16
const SETTLE_PAD_MS = 32

const rowId = row => Number(row.knowledge_point_id)
const rectId = rect => Number(String(rect.id || '').split('-').pop())

// Retain outgoing rows in their original position until their height reaches zero.
function mergeRows(previous, next) {
  const nextById = new Map(next.map(row => [rowId(row), row]))
  const merged = []
  let cursor = 0
  for (const row of previous) {
    if (!nextById.has(rowId(row))) merged.push({ ...row, indexFoldLeaving: true })
    else {
      while (cursor < next.length) {
        const item = next[cursor++]
        merged.push(item)
        if (rowId(item) === rowId(row)) break
      }
    }
  }
  return merged.concat(next.slice(cursor))
}

class IndexFoldMotion {
  constructor(page) {
    this.page = page
    this.token = 0
    this.target = null
  }

  cancel(commit = false) {
    this.token += 1
    clearTimeout(this.frameTimer)
    clearTimeout(this.settleTimer)
    if (commit && this.target && !this.page._unloaded) {
      this.page.setData({ ...this.target, indexRenderNodes: null, indexMoreVisible: false, indexMoreStyle: '' })
    }
    this.target = null
  }

  isCurrent(token) {
    return token === this.token && !this.page._unloaded && this.page._pageVisible !== false
  }

  measure(selector, includeOpacity, callback) {
    try {
      let query = wx.createSelectorQuery()
      if (query.in) query = query.in(this.page)
      const nodes = query.selectAll(selector)
      if (includeOpacity) nodes.fields({ id: true, size: true, computedStyle: ['opacity'] })
      else nodes.boundingClientRect()
      query.exec(result => callback(Array.isArray(result && result[0]) ? result[0] : []))
    } catch (_) { callback([]) }
  }

  update(payload, callback) {
    const previous = this.page.data.indexRenderNodes || this.page.data.indexNodes || []
    this.cancel()
    const token = this.token
    this.target = { ...payload, indexNodes: payload.indexNodes.map(row => ({ ...row, indexEntering: false })) }
    this.measure('.index-fold-slot', true, rects => {
      if (!this.isCurrent(token)) return
      if (!rects.length) { this.finish(token, callback); return }
      this.prime(previous, this.target, rects, token, callback)
    })
  }

  prime(previous, payload, rects, token, callback) {
    const current = new Map(rects.map(rect => [rectId(rect), rect]))
    const previousById = new Map(previous.map(row => [rowId(row), row]))
    const rows = mergeRows(previous, payload.indexNodes).map(row => {
      const rect = current.get(rowId(row))
      const rendered = previousById.get(rowId(row))
      const previousStyle = rect && rendered && rendered.indexFoldStyle
      const height = rect ? Math.max(0, Number(rect.height) || 0) : 0
      const opacity = rect && Number.isFinite(Number(rect.opacity)) ? Number(rect.opacity) : (rect ? 1 : 0)
      return {
        ...row,
        indexEntering: false,
        // Preserve the live CSS transition when a reader reverses direction.
        // A measured height has already aged by the time setData reaches the view.
        indexFoldStyle: previousStyle || `height:${height}px;opacity:${opacity};transition:none;`,
      }
    })
    const footer = current.get(0)
    const footerStyle = footer && this.page.data.indexMoreStyle
    this.page.setData({
      ...payload,
      indexRenderNodes: rows,
      indexMoreVisible: Boolean(footer || payload.hasMore),
      indexMoreStyle: footerStyle || `height:${footer ? Number(footer.height) || 0 : 0}px;opacity:${footer ? Number(footer.opacity) : 0};transition:none;`,
    }, () => {
      if (!this.isCurrent(token)) return
      if (typeof callback === 'function') callback()
      if (!this.isCurrent(token)) return
      this.measure('.index-fold-body', false, sizes => this.prepare(rows, sizes, token))
    })
  }

  prepare(rows, sizes, token) {
    if (!this.isCurrent(token)) return
    const heights = new Map(sizes.map(rect => [rectId(rect), Number(rect.height)]))
    if (rows.some(row => !row.indexFoldLeaving && !(heights.get(rowId(row)) > 0)) ||
        (this.target.hasMore && !(heights.get(0) > 0))) {
      this.finish(token)
      return
    }
    const closing = rows.some(row => row.indexFoldLeaving) || (this.target.hasMore === false && heights.has(0))
    const duration = closing ? COLLAPSE_MS : EXPAND_MS
    const patch = {}
    rows.forEach((row, index) => {
      const height = row.indexFoldLeaving ? 0 : heights.get(rowId(row))
      patch[`indexRenderNodes[${index}].indexFoldStyle`] =
        `height:${height}px;opacity:${row.indexFoldLeaving ? 0 : 1};--index-fold-duration:${duration}ms;`
    })
    patch.indexMoreStyle = `height:${this.target.hasMore ? heights.get(0) : 0}px;opacity:${this.target.hasMore ? 1 : 0};--index-fold-duration:${duration}ms;`
    // The selector query has committed the initial layout. Retarget on the next
    // view update without inserting a fixed pause after both bridge round trips.
    const start = () => {
      if (!this.isCurrent(token)) return
      this.page.setData(patch, () => {
        if (!this.isCurrent(token)) return
        this.settleTimer = setTimeout(() => this.finish(token), duration + SETTLE_PAD_MS)
      })
    }
    if (typeof wx.nextTick === 'function') wx.nextTick(start)
    else this.frameTimer = setTimeout(start, FRAME_MS)
  }

  finish(token, callback) {
    if (!this.isCurrent(token) || !this.target) return
    const payload = this.target
    this.target = null
    this.page.setData({ ...payload, indexRenderNodes: null, indexMoreVisible: false, indexMoreStyle: '' }, callback)
  }
}

module.exports = { IndexFoldMotion }
