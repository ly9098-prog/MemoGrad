const { getNavigationMetrics } = require('../../utils/navigation')
Component({
  properties: {
    title: { type: String, value: '' },
    caption: { type: String, value: '' },
    subtitle: { type: String, value: '' },
    variant: { type: String, value: 'light' },
    backgroundColor: { type: String, value: '' },
    showBack: { type: Boolean, value: true },
    fixed: { type: Boolean, value: true },
    elevated: { type: Boolean, value: false },
  },

  data: {
    navHeight: 88,
    statusBarHeight: 20,
    contentHeight: 44,
    menuRight: 16,
    menuWidth: 88,
  },

  lifetimes: {
    attached() {
      this._measureNavigation()
    },
  },

  pageLifetimes: { resize() { this._measureNavigation() } },

  methods: {
    _measureNavigation() {
      const { statusBarHeight, navHeight, navContentHeight: contentHeight, menuRight, menuWidth } = getNavigationMetrics()

      this.setData({
        navHeight,
        statusBarHeight,
        contentHeight,
        menuRight,
        menuWidth,
      })
    },

    onBack() {
      this.triggerEvent('back')
    },
  },
})
