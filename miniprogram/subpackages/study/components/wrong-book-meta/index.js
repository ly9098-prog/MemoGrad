Component({
  properties: {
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
    toggle() {
      this.setData({ expanded: !this.data.expanded })
    },
  },
})
