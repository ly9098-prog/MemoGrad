
const config = require('../config')

function _rawRequest(method, url, data, header, timeout) {
  return new Promise((resolve, reject) => {
    wx.request({
      url: `${config.BASE_URL}${url}`,
      method,
      data: data,
      header,
      timeout: timeout || 30000,
      success: resolve,
      fail: reject,
    })
  })
}

function _rawUploadFile(url, filePath, name, formData, header, timeout) {
  return new Promise((resolve, reject) => {
    wx.uploadFile({
      url: `${config.BASE_URL}${url}`,
      filePath,
      name: name || 'file',
      formData: formData || {},
      header,
      timeout: timeout || 30000,
      success: resolve,
      fail: reject,
    })
  })
}

module.exports = {
  rawRequest: _rawRequest,
  rawUploadFile: _rawUploadFile,
}
