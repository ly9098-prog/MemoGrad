Component({
  options: { multipleSlots: true },
  properties: {
    card: Boolean,
    subject: String,
    wrongCount: Number,
    status: String,
    tone: String,
    mastery: Number,
    reviewCount: Number,
    lastError: String,
    reason: String,
  },
  data: { expanded: false },
  methods: {
    openQuestion() {
      this.triggerEvent('open')
    },
    toggle() {
      this.setData({ expanded: !this.data.expanded })
    },
  },
})
