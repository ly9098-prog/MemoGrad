// The formula card and wrong-book card provide their own faces in this shell.
Component({
  options: { virtualHost: true },
  properties: {
    enabled: { type: Boolean, value: false },
    angle: { type: Number, value: 0 },
    resetting: { type: Boolean, value: false },
  },
})
