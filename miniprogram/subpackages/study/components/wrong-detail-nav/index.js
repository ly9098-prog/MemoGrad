const { questionHeading } = require('../../utils/question-heading')

Component({
  properties: {
    question: { type: Object, value: null },
    subject: { type: String, value: '' },
    currentIndex: { type: Number, value: 0 },
    totalCount: { type: Number, value: 1 },
  },
  data: { typeLabel: '' },
  observers: {
    question(question) { this.setData({ typeLabel: questionHeading(question).typeLabel }) },
  },
  methods: {
    goBack() { this.triggerEvent('back') },
  },
})
