/**
 * Export API service — wraps export-related API calls and polling.
 *
 * 因微信小程序禁止独立分包间互相引用，能力检测逻辑（getCapabilities /
 * getExportCapabilityErrorMessage）在 study 子包（subpackages/study/utils/export-capability.js）
 * 中有一份有意重复的实现。请勿抽回主包；两处行为一致，见 tests/test-export-capability-error.js。
 */
const api = require('../../../utils/api')

/**
 * Get user export capabilities (feature flags + whitelist check).
 */
function getCapabilities() {
  return api.get('/exports/capabilities')
}

/**
 * Preview export count for a given range + filters.
 */
function previewCount(params) {
  return api.post('/exports/preview-count', params)
}

/**
 * Create a new export task.
 */
function createExport(params) {
  return api.post('/exports', params)
}

/**
 * List export records for the current user.
 */
function listExports(page = 1, pageSize = 20) {
  return api.get('/exports', { page, page_size: pageSize })
}

/**
 * Get a single export task's details.
 */
function getExport(taskId) {
  return api.get(`/exports/${taskId}`)
}

/**
 * Get download info for a completed export.
 */
function getDownloadInfo(taskId) {
  return api.get(`/exports/${taskId}/download`)
}

/**
 * Get the file stream URL for local-storage exports.
 */
function getFileUrl(taskId, version) {
  const config = require('../../../config')
  const suffix = version ? '?v=' + encodeURIComponent(String(version)) : ''
  return config.BASE_URL + '/exports/' + taskId + '/file' + suffix
}

/**
 * Delete an export task.
 */
function deleteExport(taskId) {
  return api.del(`/exports/${taskId}`)
}

/**
 * Retry a failed export task.
 */
function retryExport(taskId) {
  return api.post(`/exports/${taskId}/retry`)
}

/**
 * Re-export using the original snapshot and config.
 */
function reExport(taskId) {
  return api.post(`/exports/${taskId}/re-export`)
}

/**
 * Get a user-facing error message for capability check failures.
 *
 * @param {Error|null} error - The ApiError or raw error object, or null if capability response was received.
 * @param {object|null} capability - The capability response (if received).
 * @returns {string} User-facing error message.
 */
function getExportCapabilityErrorMessage(error, capability) {
  // Capability response with reason_code
  if (capability) {
    if (capability.reason_code === 'feature_disabled') {
      return '导出功能当前已关闭'
    }
    if (capability.reason_code === 'user_not_allowed') {
      return '当前账号暂未获得导出权限'
    }
    // Unknown reason_code — fall through
  }

  // Network or API error
  if (error) {
    if (error.code === 'NETWORK_ERROR' || error.code === 'AUTH_REQUIRED') {
      return '无法连接导出服务，请检查网络和小程序环境配置'
    }
    // 优先使用服务端返回的消息
    if (error.message && !error.message.includes('请求失败')) {
      return error.message
    }
  }

  return '获取导出能力失败，请稍后重试'
}

module.exports = {
  getCapabilities,
  previewCount,
  createExport,
  listExports,
  getExport,
  getDownloadInfo,
  getFileUrl,
  deleteExport,
  retryExport,
  reExport,
  getExportCapabilityErrorMessage,
}
