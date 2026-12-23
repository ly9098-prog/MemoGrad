const api = require('../../../../utils/api')
const storage = require('../../../../utils/storage')
const content = require('../../utils/formula-content')
const Parser = require('../../utils/mp-html-parser')
const LatexPlugin = require('../../utils/katex/index')

// Store only the public excerpt. KaTeX nodes and personal reader state stay off disk.
const CACHE_KEY = 'home_daily_formula_v1'

function parse(html) {
  return new Parser({
    properties: { editable: false, containerStyle: '', mathLayout: 'natural' },
    imgList: [],
    plugins: [new LatexPlugin()],
  }).parse(html)
}

function renderExcerpt(excerpt) {
  if (!excerpt || !Number.isSafeInteger(excerpt.id) || excerpt.id <= 0 ||
      typeof excerpt.title !== 'string' || !excerpt.title.trim() ||
      typeof excerpt.latex !== 'string' || !excerpt.latex.trim()) return null
  const mathNodes = parse(content.serializeMathHtml(excerpt.latex, false))
  // The reader plugin falls back to plain source on parse failure. Skip that row here.
  if (!mathNodes.some(node => node.children && node.children.some(child => child.l === 'T'))) return null
  const titleNodes = parse(content.normalizeMixedContent(excerpt.title))
  return { id: excerpt.id, title: excerpt.title, titleNodes, mathNodes }
}

function pickExcerpt(card, day) {
  const title = String(card.title || '').trim()
  for (const block of content.prepareFormulaBlocks(card)) {
    for (const row of block.readingRows) {
      const excerpt = { day, id: Number(card.id), title, latex: row.latex }
      const preview = renderExcerpt(excerpt)
      if (preview) return { excerpt, preview }
    }
  }
  return null
}

Component({
  options: { styleIsolation: 'apply-shared' },
  properties: {
    day: { type: String, observer: 'loadDailyFormula' },
  },
  data: { preview: null, failed: false, wide: false },

  lifetimes: {
    attached() {
      this._attached = true
      this.loadDailyFormula()
    },
    detached() {
      this._attached = false
      this._day = null
    },
  },

  pageLifetimes: {
    resize() {
      if (this.data.preview) this.measureFormula()
    },
  },

  methods: {
    measureFormula() {
      const day = this._day
      const query = this.createSelectorQuery()
      query.select('.daily-scroll').boundingClientRect()
      query.select('.daily-line').boundingClientRect()
      query.exec(([frame, line]) => {
        if (day !== this._day || !frame || !line || !frame.width) return
        const wide = line.width > frame.width + 1
        if (wide !== this.data.wide) this.setData({ wide })
      })
    },

    showFormula(preview) {
      this.setData({ preview, failed: false, wide: false }, () => this.measureFormula())
    },

    async loadDailyFormula() {
      const day = this.data.day
      if (!this._attached || !day || this._day === day) return
      this._day = day
      const cached = storage.get(CACHE_KEY)
      if (cached && cached.day === day) {
        const preview = renderExcerpt(cached)
        if (preview) return this.showFormula(preview)
      }
      this.setData({ preview: null, failed: false })

      const excluded = []
      if (cached && cached.day !== day && Number.isSafeInteger(cached.id)) excluded.push(cached.id)
      try {
        // A published card can contain only prose. Try one alternate in that case.
        for (let attempt = 0; attempt < 2; attempt++) {
          const params = { library_type: 'formula', study_card_type: 'formula' }
          if (excluded.length) params.exclude_ids = excluded.join(',')
          const card = await api.request('GET', '/formulas/random/next', params, {
            auth: 'none', suppressNetworkToast: true,
          })
          if (this._day !== day) return
          if (!card || !card.id) break
          const entry = pickExcerpt(card, day)
          if (entry) {
            storage.set(CACHE_KEY, entry.excerpt)
            this.showFormula(entry.preview)
            return
          }
          excluded.push(card.id)
        }
      } catch (error) {
        if (this._day !== day) return
      }
      this._day = null
      this.setData({ failed: true })
    },

    startRecitation() {
      const preview = this.data.preview
      if (!preview || this._opening) return
      this._opening = true
      wx.navigateTo({
        url: '/subpackages/formulas/reader/index?id=' + preview.id + '&mode=recite',
        complete: () => { this._opening = false },
      })
    },
  },
})
