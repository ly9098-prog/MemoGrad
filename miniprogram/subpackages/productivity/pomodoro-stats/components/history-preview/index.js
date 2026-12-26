const PREVIEW_COUNT = 3

Component({
  properties: {
    items: { type: Array, value: [] },
    total: { type: Number, value: 0 },
    theme: { type: String, value: 'light' },
    date: {
      type: String,
      value: '',
      observer(value, previous) {
        if (value !== previous && this.data.expanded) this.setData({ expanded: false })
      },
    },
  },
  data: {
    expanded: false,
    visibleItems: [],
    hiddenCount: 0,
    recordCount: 0,
    truncated: false,
  },
  observers: {
    'items, total, expanded'() {
      const items = Array.isArray(this.data.items) ? this.data.items : []
      const total = Number(this.data.total)
      const recordCount = Math.max(items.length, Number.isFinite(total) ? Math.floor(total) : 0)
      this.setData({
        visibleItems: this.data.expanded ? items : items.slice(0, PREVIEW_COUNT),
        hiddenCount: Math.max(0, items.length - PREVIEW_COUNT),
        recordCount,
        truncated: recordCount > items.length,
      })
    },
  },
  methods: {
    toggleExpanded() {
      if (!Array.isArray(this.data.items) || this.data.items.length <= PREVIEW_COUNT) return
      this.setData({ expanded: !this.data.expanded })
    },
  },
})
