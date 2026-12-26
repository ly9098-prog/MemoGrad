const SIZE = 216
const TAU = Math.PI * 2
const PALETTES = {
  light: { face: '#f8fbf9', ink: '#18352e', tick: '#a6b9b1', focus: '#279676', hand: '#e99162', track: '#e2ebe6', rim: '#d4e1da' },
  dark: { face: '#18211e', ink: '#e6f2ec', tick: '#71857d', focus: '#78c9a8', hand: '#e7a477', track: '#2b3933', rim: '#34463d' },
}

function normalizeMinutes(value) {
  const minutes = Number(value)
  return Number.isFinite(minutes) ? Math.max(0, Math.min(120, minutes)) : 25
}

Component({
  properties: {
    minutes: { type: Number, value: 25 },
    theme: { type: String, value: 'light' },
    adjusting: { type: Boolean, value: false },
  },
  observers: {
    'minutes, theme, adjusting'() {
      if (!this._canvas || this._hidden) return
      const target = normalizeMinutes(this.properties.minutes)
      if (target !== this._target) this._animateTo(target)
      else this._draw()
    },
  },
  lifetimes: {
    ready() {
      this.createSelectorQuery().select('#dial').fields({ node: true, size: true }).exec(results => {
        const field = results && results[0]
        if (this._detached || !field || !field.node || !field.width || !field.height) return
        this._canvas = field.node
        const ratio = wx.getWindowInfo().pixelRatio || 1
        this._canvas.width = Math.round(field.width * ratio)
        this._canvas.height = Math.round(field.height * ratio)
        this._context = this._canvas.getContext('2d')
        this._context.scale(this._canvas.width / SIZE, this._canvas.height / SIZE)
        this._minutes = this._target = normalizeMinutes(this.properties.minutes)
        if (!this._hidden) this._draw()
      })
    },
    detached() {
      this._detached = true
      this._cancelFrame()
      this._context = null
      this._canvas = null
    },
  },
  pageLifetimes: {
    hide() {
      this._hidden = true
      this._cancelFrame()
    },
    show() {
      this._hidden = false
      if (!this._canvas) return
      this._minutes = this._target = normalizeMinutes(this.properties.minutes)
      this._draw()
    },
  },
  methods: {
    _cancelFrame() {
      if (this._frame != null && this._canvas) this._canvas.cancelAnimationFrame(this._frame)
      this._frame = null
    },
    _animateTo(target) {
      this._cancelFrame()
      const start = this._minutes
      const startedAt = Date.now()
      const duration = this.properties.adjusting ? 110 : 260
      this._target = target
      const step = () => {
        this._frame = null
        if (this._detached || this._hidden) return
        const progress = Math.min(1, Math.max(0, (Date.now() - startedAt) / duration))
        const eased = 1 - Math.pow(1 - progress, 3)
        this._minutes = start + (target - start) * eased
        this._draw()
        if (progress < 1) this._frame = this._canvas.requestAnimationFrame(step)
      }
      this._frame = this._canvas.requestAnimationFrame(step)
    },
    _draw() {
      const ctx = this._context
      const colors = PALETTES[this.properties.theme] || PALETTES.light
      const progress = Math.min(this._minutes / 60, 1)
      ctx.clearRect(0, 0, SIZE, SIZE)
      ctx.fillStyle = colors.face
      ctx.beginPath()
      ctx.arc(108, 108, 102, 0, TAU)
      ctx.fill()
      ctx.lineWidth = 1
      ctx.strokeStyle = colors.rim
      ctx.beginPath()
      ctx.arc(108, 108, 101.5, 0, TAU)
      ctx.stroke()
      ctx.lineWidth = 12
      ctx.lineCap = 'round'
      ctx.strokeStyle = colors.track
      ctx.beginPath()
      ctx.arc(108, 108, 102, 0, TAU)
      ctx.stroke()
      if (progress > 0) {
        ctx.strokeStyle = colors.focus
        ctx.beginPath()
        ctx.arc(108, 108, 102, -Math.PI / 2, -Math.PI / 2 + TAU * progress)
        ctx.stroke()
      }
      ctx.save()
      ctx.translate(108, 108)
      for (let tick = 0; tick < 60; tick++) {
        const major = tick % 5 === 0
        ctx.lineWidth = major ? 2.5 : 1
        ctx.strokeStyle = major ? colors.ink : colors.tick
        ctx.beginPath()
        ctx.moveTo(0, major ? -77 : -84)
        ctx.lineTo(0, -89)
        ctx.stroke()
        ctx.rotate(TAU / 60)
      }
      ctx.rotate(this._minutes / 60 * TAU)
      ctx.strokeStyle = colors.hand
      ctx.lineWidth = 4
      ctx.lineCap = 'round'
      ctx.beginPath()
      ctx.moveTo(0, 12)
      ctx.lineTo(0, -70)
      ctx.stroke()
      ctx.fillStyle = colors.ink
      ctx.beginPath()
      ctx.arc(0, 0, 6, 0, TAU)
      ctx.fill()
      ctx.fillStyle = colors.hand
      ctx.beginPath()
      ctx.arc(0, 0, 2, 0, TAU)
      ctx.fill()
      ctx.restore()
    },
  },
})
