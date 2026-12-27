// Keep the full batch in the logic layer. The runner's answer card only needs
// IDs and completion flags, not every stem, option and image in the batch.
function getQuestions(page) {
  return page._practiceSession.questions || page.data.questions || []
}

function setQuestions(page, questions) {
  page._practiceSession.questions = questions
  return questions.map(question => ({ id: question.id, _answered: Boolean(question._answered) }))
}

module.exports = { getQuestions, setQuestions }
