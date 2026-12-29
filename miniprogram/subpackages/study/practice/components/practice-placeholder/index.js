Component({
  properties: {
    customNavigation: { type: Boolean, value: false },
    navigationBarHeight: { type: Number, value: 44 },
  },
  methods: {
    goBack() {
      this.triggerEvent('exit')
    },
  },
})
