// Cầu nối cho bản GeckoView: cùng tên hàm với window.NctApp của bản WebView,
// nhưng gửi qua native messaging (browser.runtime.sendNativeMessage) và trả về Promise.
// __realBrowser là đối tượng `browser` thật của content script (truyền vào closure của bundle).
var __NCT_BRIDGE = (function (rb) {
  function call(cmd, args) {
    return rb.runtime.sendNativeMessage('nctapp', Object.assign({ cmd: cmd }, args || {}))
  }
  return {
    getSettings: function () { return call('getSettings') },
    beginFile: function (t, name, mime) { return call('beginFile', { name: name, mime: mime }) },
    appendBase64: function (t, id, b64) { return call('appendBase64', { id: id, b64: b64 }) },
    finishFile: function (t, id) { return call('finishFile', { id: id }) },
    abortFile: function (t, id) { return call('abortFile', { id: id }) },
    saveText: function (t, name, content) { return call('saveText', { name: name, content: content }) },
    downloadUrl: function (t, url, name, mime) { return call('downloadUrl', { url: url, name: name, mime: mime }) },
    confirm: function (t, message) { return call('confirm', { message: message }) },
    toast: function (t, message) { return call('toast', { message: message }) },
  }
})(__realBrowser)

// injected.js phải chạy trong trang (không phải content script) để đọc được Nuxt/Pinia của NCT
var __NCT_GETURL = function (p) { return __realBrowser.runtime.getURL(p) }
