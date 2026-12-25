
function safeDecodeURIComponent(value, fallback) {
if (typeof value !== 'string') return arguments.length >= 2 ? fallback : ''
try {
return decodeURIComponent(value)
} catch (_) {
return arguments.length >= 2 ? fallback : value
}
}
module.exports = {
safeDecodeURIComponent: safeDecodeURIComponent,
}
