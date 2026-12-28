var appendRenderPatch = require('./question-render-patch')
var appendAnswerPatch = require('../../../../utils/quiz-runner/question-answer-patch')
var commitQuestionView = require('../../../../utils/quiz-runner/question-view-commit')

function syncQuestion(q, answerState, questionAdapter) {
  if (!q) {
    this.setData({ _displayQuestion: null, _qTypeLabel: '', _codeLines: [], _mixedBlocks: [], _questionImages: [], _optionList: [], _blankOptionGroups: [], _hasBlankOptionGroups: false, _isMultiBlankMultiple: false, _renderUnknownMode: false, _renderFallbackText: '' })
    this._lastRenderModel = null
    this._lastQuestionId = null
    this._hasRenderedQuestion = false
    this._lastSelectionState = null
    return
  }
  var questionId = q.id == null ? '' : String(q.id)
  var questionIdentity = questionId
    ? 'id:' + questionId
    : 'index:' + String(this.data.currentIndex)
  var questionChanged = questionIdentity !== this._lastQuestionId
  var wasRendered = this._hasRenderedQuestion
  this._lastQuestionId = questionIdentity
  var model = q._renderModel || {}
  var renderModelChanged = this._lastRenderModel !== model
  var shouldResetViewport = wasRendered && questionChanged
  this._hasRenderedQuestion = true
  this._lastRenderModel = model
  var selectionOnly = this._lastSelectionState && !questionChanged && !renderModelChanged && answerState &&
    String(answerState.questionId) === questionId &&
    answerState.renderKey && answerState.renderKey === q._renderKey
  var data = selectionOnly ? {} : { _displayQuestion: q }
  if (renderModelChanged) {
    appendRenderPatch(this, q, model, data)
  }
  var answerPatch = {}
  appendAnswerPatch(answerPatch, q, answerState, questionId, questionAdapter)
  if (selectionOnly) appendAnswerPatch.appendSelections(data, this._lastSelectionState, answerPatch)
  else Object.assign(data, answerPatch)
  this._lastSelectionState = answerState && answerState.renderKey && answerState.renderKey === q._renderKey
    ? appendAnswerPatch.captureSelections(answerPatch) : null
  if (Object.keys(data).length) commitQuestionView(this, data, shouldResetViewport, questionChanged)
}

module.exports = syncQuestion
