// ========================================================
// app-shim.js — thay thế API của extension khi chạy trong app Android.
// Được ghép vào CÙNG một closure với tagger.js, injected.js và content.js
// (xem MainActivity.buildInjectScript), nên biến ở đây là riêng tư với trang.
// Cần sẵn: __NCT_TOKEN, __NCT_LANG, __NCT_VERSION, __NCT_MESSAGES, __NCT_CSS, window.NctApp
// ========================================================

// Cầu nối: GeckoView dùng native messaging (__NCT_BRIDGE, trả về Promise), WebView dùng window.NctApp (đồng bộ).
// Mọi lời gọi đều qua await nên chạy được với cả hai.
var __nctBridge = (typeof __NCT_BRIDGE !== 'undefined' && __NCT_BRIDGE) || window.NctApp
var __nctContent = null // gán bởi content.js ("__nctContent = new NctDownloader()")
var __nctListeners = []
var __nctCallbacks = {}
var __nctSeq = 0

var __NCT_TEXT = {
  vi: {
    fab: 'Tải bài này',
    fabPlaylist: 'Tải cả danh sách',
    confirmPlaylist: 'Tải $1 bài hát trong "$2"? Mỗi bài lấy chất lượng cao nhất có sẵn.',
    progress: 'Đang tải $1% · $2',
    progressQueue: '[$1] ',
    tagging: 'Đang ghi thông tin · $1',
    saving: 'Đang lưu · $1',
    playlistDone: 'Đã tải $1/$2 bài. Lưu trong Download/NCT Downloader',
    noLink: 'Không có link tải cho bài này',
  },
  en: {
    fab: 'Download this song',
    fabPlaylist: 'Download playlist',
    confirmPlaylist: 'Download $1 songs from "$2"? Each song uses the best available quality.',
    progress: 'Downloading $1% · $2',
    progressQueue: '[$1] ',
    tagging: 'Writing tags · $1',
    saving: 'Saving · $1',
    playlistDone: 'Downloaded $1/$2 songs to Download/NCT Downloader',
    noLink: 'No download link for this song',
  },
}

function __nctFill(str, subs) {
  if (subs == null) return str
  if (!Array.isArray(subs)) subs = [subs]
  return str.replace(/\$(\d)/g, function (all, n) {
    var v = subs[n - 1]
    return v == null ? '' : String(v)
  })
}

function __nctText(key, subs) {
  var t = (__NCT_TEXT[__NCT_LANG] || __NCT_TEXT.vi)[key] || key
  return __nctFill(t, subs)
}

// chrome.i18n.getMessage: hỗ trợ placeholders kiểu $FILENAME$ → $1
function __nctMsg(key, subs) {
  var e = __NCT_MESSAGES[key]
  if (!e) return ''
  var m = e.message
  if (e.placeholders) {
    m = m.replace(/\$([A-Za-z0-9_]+)\$/g, function (all, name) {
      var p = e.placeholders[name.toLowerCase()]
      return p ? p.content : all
    })
  }
  return __nctFill(m, subs)
}

function __nctDispatch(msg) {
  __nctListeners.forEach(function (fn) {
    try {
      fn(msg, {}, function () {})
    } catch (e) {}
  })
}

// ---------- API giả lập cho content.js ----------
var browser = {
  runtime: {
    getURL: function (p) {
      // Gecko: injected.js nạp từ extension vào trang; WebView: đã chèn sẵn nên trả script rỗng
      if (typeof __NCT_GETURL === 'function') return __NCT_GETURL(p)
      return 'data:text/javascript,'
    },
    getManifest: function () {
      return { version: __NCT_VERSION }
    },
    onMessage: {
      addListener: function (fn) {
        __nctListeners.push(fn)
      },
    },
    sendMessage: function (msg) {
      return __nctHandle(msg || {})
    },
  },
  i18n: { getMessage: __nctMsg },
  storage: {
    local: {
      get: function (keys) {
        var out = {}
        ;[].concat(keys || []).forEach(function (k) {
          try {
            var v = localStorage.getItem('nctapp:' + k)
            if (v != null) out[k] = JSON.parse(v)
          } catch (e) {}
        })
        return Promise.resolve(out)
      },
      set: function (obj) {
        Object.keys(obj || {}).forEach(function (k) {
          try {
            localStorage.setItem('nctapp:' + k, JSON.stringify(obj[k]))
          } catch (e) {}
        })
        return Promise.resolve()
      },
    },
  },
}

async function __nctHandle(msg) {
  try {
    if (msg.action === 'download_song') return await __nctDownload(msg.data || {})
    if (msg.action === 'download_lyric') {
      var d = msg.data || {}
      var ext = d.format === 'txt' ? 'txt' : 'lrc'
      var r = JSON.parse(await __nctBridge.saveText(__NCT_TOKEN, __nctSanitize(d.filename + '.' + ext), d.content || ''))
      return { success: !!r.ok, error: r.ok ? undefined : 'save failed' }
    }
    if (msg.action === 'open_popup') {
      __nctPlaylist(msg.data || {})
      return { success: true }
    }
  } catch (e) {
    return { success: false, error: (e && e.message) || String(e) }
  }
  return { success: false, error: 'unsupported: ' + msg.action }
}

// ---------- Tiện ích ----------
function __nctSanitize(filename) {
  var dot = filename.lastIndexOf('.')
  var ext = dot !== -1 ? filename.slice(dot) : ''
  var name = (dot !== -1 ? filename.slice(0, dot) : filename)
    .replace(/[<>:"/\\|?*]/g, '_')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/^\.+|\.+$/g, '')
  if (name.length > 200) name = name.slice(0, 200).trim()
  return (name || 'song') + ext
}

function __nctAskPage(type, payload, respType, timeoutMs) {
  return new Promise(function (resolve, reject) {
    var requestId = 'app-' + Date.now() + '-' + ++__nctSeq
    var timer = setTimeout(function () {
      window.removeEventListener('message', handler)
      reject(new Error('timeout'))
    }, timeoutMs || 15000)
    function handler(ev) {
      var dd = ev.data
      if (!dd || typeof dd !== 'object' || dd.type !== respType || dd.requestId !== requestId) return
      clearTimeout(timer)
      window.removeEventListener('message', handler)
      resolve(dd)
    }
    window.addEventListener('message', handler)
    window.postMessage(Object.assign({ type: type, requestId: requestId }, payload), '*')
  })
}

function __nctProgress(text) {
  var c = document.querySelector('.nct-toast-container')
  if (!c) {
    c = document.createElement('div')
    c.className = 'nct-toast-container'
    document.body.appendChild(c)
  }
  var el = document.getElementById('nct-app-progress')
  if (!text) {
    if (el) el.remove()
    return
  }
  if (!el) {
    el = document.createElement('div')
    el.id = 'nct-app-progress'
    el.className = 'nct-toast info show'
    el.innerHTML = '<span class="nct-app-spinner"></span><span></span>'
    c.appendChild(el)
  }
  el.lastChild.textContent = text
}

async function __nctFetchBytes(url, onProgress) {
  var res = await fetch(url)
  if (!res.ok) throw new Error('HTTP ' + res.status)
  var type = res.headers.get('content-type') || ''
  if (/text\/html|application\/json/i.test(type)) throw new Error('not audio')
  var total = parseInt(res.headers.get('content-length') || '0', 10)
  if (!res.body || !res.body.getReader) return new Uint8Array(await res.arrayBuffer())
  var reader = res.body.getReader()
  var chunks = []
  var received = 0
  var last = -1
  while (true) {
    var step = await reader.read()
    if (step.done) break
    chunks.push(step.value)
    received += step.value.length
    if (total > 0 && onProgress) {
      var pct = Math.floor((received / total) * 100)
      if (pct !== last) {
        last = pct
        onProgress(pct)
      }
    }
  }
  var out = new Uint8Array(received)
  var off = 0
  chunks.forEach(function (c) {
    out.set(c, off)
    off += c.length
  })
  return out
}

// Ảnh bìa NCT là WebP → đổi sang JPEG ≤1000px (không dùng OffscreenCanvas để chạy được trên WebView cũ hơn)
async function __nctCover(urls) {
  for (var i = 0; i < urls.length; i++) {
    if (!urls[i]) continue
    var objUrl = null
    try {
      var res = await fetch(urls[i])
      if (!res.ok) continue
      objUrl = URL.createObjectURL(await res.blob())
      var img = await new Promise(function (resolve, reject) {
        var im = new Image()
        im.onload = function () { resolve(im) }
        im.onerror = reject
        im.src = objUrl
      })
      var scale = Math.min(1, 1000 / Math.max(img.naturalWidth, img.naturalHeight))
      var w = Math.max(1, Math.round(img.naturalWidth * scale))
      var h = Math.max(1, Math.round(img.naturalHeight * scale))
      var canvas = document.createElement('canvas')
      canvas.width = w
      canvas.height = h
      var ctx = canvas.getContext('2d')
      ctx.fillStyle = '#ffffff'
      ctx.fillRect(0, 0, w, h)
      ctx.drawImage(img, 0, 0, w, h)
      var jpeg = await new Promise(function (resolve) { canvas.toBlob(resolve, 'image/jpeg', 0.92) })
      if (!jpeg) continue
      return { data: new Uint8Array(await jpeg.arrayBuffer()), mime: 'image/jpeg', width: w, height: h }
    } catch (e) {
      // thử ảnh tiếp theo
    } finally {
      if (objUrl) URL.revokeObjectURL(objUrl)
    }
  }
  return null
}

function __nctBuildTags(meta, lyric) {
  var year = ''
  if (meta.releaseDate) {
    var d = new Date(Number(meta.releaseDate) + 7 * 3600 * 1000) // giờ Việt Nam
    if (!isNaN(d)) year = String(d.getUTCFullYear())
  }
  return {
    title: meta.title,
    artist: meta.artist,
    album: meta.album,
    albumArtist: meta.albumArtist,
    year: year,
    genre: meta.genre,
    publisher: meta.publisher,
    url: meta.link,
    lyrics: lyric || '',
  }
}

function __nctToBase64(u8) {
  var s = ''
  for (var i = 0; i < u8.length; i += 0x8000) {
    s += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000))
  }
  return btoa(s)
}

// Gửi file sang Android theo từng khúc (tránh chuỗi quá lớn qua cầu nối JS)
async function __nctSaveBytes(name, mime, bytes) {
  var id = await __nctBridge.beginFile(__NCT_TOKEN, name, mime)
  if (!id) throw new Error('beginFile failed')
  var CHUNK = 384 * 1024
  for (var off = 0; off < bytes.length; off += CHUNK) {
    if (!(await __nctBridge.appendBase64(__NCT_TOKEN, id, __nctToBase64(bytes.subarray(off, off + CHUNK))))) {
      throw new Error('write failed')
    }
    await new Promise(function (r) { setTimeout(r, 0) }) // nhường luồng để trang không bị đơ
  }
  var res = JSON.parse(await __nctBridge.finishFile(__NCT_TOKEN, id))
  if (!res.ok) throw new Error('finish failed')
  return res.name
}

// ---------- Tải 1 bài (thay cho service-worker.downloadOne) ----------
async function __nctDownload(d, opts) {
  opts = opts || {}
  if (!d.url) throw new Error(__nctText('noLink'))
  var settings = {}
  try {
    settings = JSON.parse(await __nctBridge.getSettings(__NCT_TOKEN))
  } catch (e) {}

  var ext = d.quality === 'lossless' || /\.flac/i.test(d.url) ? 'flac' : /\.m4a/i.test(d.url) ? 'm4a' : 'mp3'
  var name = __nctSanitize(d.filename + '.' + ext)
  var label = (opts.queueLabel ? __nctText('progressQueue', opts.queueLabel) : '') + d.filename
  var validKey = d.songKey && String(d.songKey).indexOf('dom_') !== 0

  var lyricP = validKey && (settings.autoLrc || settings.fullMeta)
    ? __nctAskPage('GET_NCT_LYRIC', { songKey: d.songKey }, 'NCT_LYRIC_RESPONSE')
        .then(function (r) { return r && r.success && r.data ? (r.data.lrc || r.data.plain || '').trim() : '' })
        .catch(function () { return '' })
    : Promise.resolve('')

  var savedName = null
  if (ext !== 'm4a') {
    try {
      __nctProgress(__nctText('progress', [0, label]))
      var audio = await __nctFetchBytes(d.url, function (pct) {
        __nctProgress(__nctText('progress', [pct, label]))
      })
      var isFlac = audio[0] === 0x66 && audio[1] === 0x4c && audio[2] === 0x61 && audio[3] === 0x43
      var actual = isFlac ? 'flac' : 'mp3'
      var out = audio

      if (settings.fullMeta && validKey) {
        try {
          __nctProgress(__nctText('tagging', label))
          var both = await Promise.all([
            __nctAskPage('GET_NCT_SONG_META', { songKey: d.songKey }, 'NCT_SONG_META_RESPONSE').catch(function () { return null }),
            lyricP,
          ])
          var meta = both[0] && both[0].success ? both[0].data : null
          if (meta) {
            var cover = await __nctCover([meta.coverUrl, meta.coverUrlSmall])
            var tags = __nctBuildTags(meta, both[1])
            out = isFlac ? NctTagger.tagFlac(audio, tags, cover) : NctTagger.tagMp3(audio, tags, cover)
          }
        } catch (e) {
          console.warn('[NCT app] ghi tag lỗi, lưu file gốc:', e)
          out = audio
        }
      }

      if (actual !== ext) name = name.replace(/\.[^.]+$/, '.' + actual)
      __nctProgress(__nctText('saving', label))
      savedName = await __nctSaveBytes(name, isFlac ? 'audio/flac' : 'audio/mpeg', out)
    } catch (e) {
      console.warn('[NCT app] tải trong trang lỗi, chuyển sang DownloadManager:', e)
    } finally {
      __nctProgress(null)
    }
  }

  if (!savedName) {
    var mime = ext === 'flac' ? 'audio/flac' : ext === 'm4a' ? 'audio/mp4' : 'audio/mpeg'
    if (!(await __nctBridge.downloadUrl(__NCT_TOKEN, d.url, name, mime))) throw new Error(__nctMsg('toastDownloadError', d.filename) || 'download failed')
    savedName = name
  }

  if (settings.autoLrc && validKey) {
    var lrc = await lyricP
    if (lrc) await __nctBridge.saveText(__NCT_TOKEN, savedName.replace(/\.[^.]+$/, '') + '.lrc', lrc)
  }

  if (!opts.silent) __nctDispatch({ action: 'download_complete', filename: savedName })
  return { success: true, filename: savedName }
}

// ---------- Tải cả playlist / album / BXH (thay cho Download Manager của extension) ----------
function __nctConfirm(text) {
  return new Promise(function (resolve) {
    var id = ++__nctSeq
    __nctCallbacks[id] = resolve
    Promise.resolve(__nctBridge.confirm(__NCT_TOKEN, text, id)).then(function (r) {
      if (typeof r === 'boolean') window.__nctAppResolve(id, r)
    })
  })
}

window.__nctAppResolve = function (id, value) {
  var cb = __nctCallbacks[id]
  delete __nctCallbacks[id]
  if (cb) cb(!!value)
}

async function __nctPlaylist(data) {
  var songs = (data.songs || []).filter(function (s) {
    return s && s.qualityUrls && Object.keys(s.qualityUrls).length > 0
  })
  if (!songs.length) {
    __nctBridge.toast(__NCT_TOKEN, __nctMsg('toastNoSongs') || 'No songs')
    return
  }
  // Tên lấy từ tiêu đề trang trên điện thoại có đuôi "| NhacCuaTui" → bỏ đi
  var listName = String(data.albumName || data.title || 'NhacCuaTui').replace(/\s*[|\-–]\s*NhacCuaTui\s*$/i, '').trim() || 'NhacCuaTui'
  var ok = await __nctConfirm(__nctText('confirmPlaylist', [songs.length, listName]))
  if (!ok) return

  var done = 0
  for (var i = 0; i < songs.length; i++) {
    var s = songs[i]
    var q = s.qualityUrls.lossless ? 'lossless' : s.qualityUrls['320'] ? '320' : '128'
    var url = s.qualityUrls[q] || Object.keys(s.qualityUrls).map(function (k) { return s.qualityUrls[k] })[0]
    try {
      await __nctDownload(
        { url: url, filename: s.title + ' - ' + s.artist, quality: q, songKey: s.songKey || s.key },
        { silent: true, queueLabel: i + 1 + '/' + songs.length }
      )
      done++
    } catch (e) {
      console.warn('[NCT app] lỗi tải', s.title, e)
    }
  }
  __nctBridge.toast(__NCT_TOKEN, __nctText('playlistDone', [done, songs.length]))
}

// ---------- Nút tải nổi cho giao diện điện thoại ----------
// Trang NCT trên điện thoại không có danh sách .song-item hay nút "Tải về" dạng dropdown
// như bản máy tính, nên thêm một FAB gọi thẳng vào các hàm của content.js.
function __nctPageInfo() {
  var path = location.pathname
  var m = path.match(/\/(song|bai-hat)\/([A-Za-z0-9_-]+)/)
  if (m) return { type: 'song', key: m[2] }
  m = path.match(/\/(playlist|album)\/([A-Za-z0-9_-]+)/)
  if (m) return { type: 'playlist', key: m[2] }
  if (/bang-xep-hang|\/chart/.test(path)) return { type: 'playlist', key: null }
  return null
}

function __nctAppStart() {
  var style = document.createElement('style')
  style.id = 'nct-app-style'
  style.textContent =
    __NCT_CSS +
    '\n.nct-download-btn.nct-app-fab{position:fixed;right:16px;bottom:148px;z-index:2147482990;width:56px;height:56px;min-width:56px;min-height:56px;margin:0;border-radius:16px;background:var(--n-primary-container);color:var(--n-on-primary-container);box-shadow:var(--n-elev-3)}' +
    '\n.nct-download-btn.nct-app-fab svg{width:24px;height:24px}' +
    '\n.nct-download-btn.nct-app-fab.active-dropdown{background:var(--n-primary);color:var(--n-on-primary)}' +
    '\n.nct-app-spinner{width:18px;height:18px;flex-shrink:0;border-radius:50%;border:2.5px solid rgba(127,127,127,.35);border-top-color:currentColor;animation:nct-spin .9s linear infinite}' +
    '\n.nct-quality-dropdown{max-width:calc(100vw - 24px)}' +
    // Ẩn banner "Open NCT app" / "High music experience with NCT App".
    // Chỉ dùng tên class chính xác — KHÔNG dùng [class*=...]: khối bao toàn trang có class
    // "has-nct-app-banner", dùng kiểu "chứa chuỗi" sẽ ẩn mất cả trang chủ.
    '\n.nct-app-banner,.nct-detail-app-banner{display:none!important}' +
    // Nút ↓ gốc của NCT đã được tiếp quản: chấm xanh báo hiệu
    '\n.nct-app-hijacked{position:relative}' +
    '\n.nct-app-hijacked::after{content:"";position:absolute;top:2px;right:2px;width:12px;height:12px;border-radius:50%;background:#a8c7fa;box-shadow:0 0 0 2px #1f1f1f;pointer-events:none}' +
    // Nút tải trên thanh phát nhạc: được dời ra cạnh nút Play (xem vòng lặp bên dưới) để tên bài
    // tự co lại và cắt "…" thay vì bị nút đè lên
    '\n.music-info-wrap > .nct-player-download-btn{position:static;flex:0 0 auto;margin:0 6px 0 8px;width:36px;height:36px;min-width:36px;min-height:36px}' +
    '\n.music-info-wrap > .music-info{min-width:0;overflow:hidden}'
  ;(document.head || document.documentElement).appendChild(style)

  // Tiếp quản nút ↓ gốc trên giao diện điện thoại (.round-action-btn có icon tải)
  var NATIVE_DL = '.round-action-btn'
  function nativeDownloadButton() {
    var list = document.querySelectorAll(NATIVE_DL)
    for (var i = 0; i < list.length; i++) {
      var u = list[i].querySelector('use')
      var href = u && (u.getAttribute('xlink:href') || u.getAttribute('href'))
      if (href && /download/i.test(href)) return list[i]
    }
    return null
  }
  document.addEventListener('click', function (e) {
    var t = e.target && e.target.closest ? e.target.closest(NATIVE_DL) : null
    if (!t || t !== nativeDownloadButton()) return
    var info = __nctPageInfo()
    if (!info || !__nctContent) return
    // Chặn hành vi gốc của NCT (popup mời cài app / VIP)
    e.preventDefault()
    e.stopPropagation()
    e.stopImmediatePropagation()
    if (info.type === 'song') __nctContent.openQualityDropdown(t, info.key, null, null)
    else __nctContent.downloadPlaylist(info.key)
  }, true)

  var fab = document.createElement('button')
  fab.type = 'button'
  fab.className = 'nct-download-btn nct-app-fab'
  fab.innerHTML = '<svg viewBox="0 0 24 24"><path d="M5 20h14v-2H5v2zM19 9h-4V3H9v6H5l7 7 7-7z"/></svg>'
  fab.style.display = 'none'
  fab.addEventListener('click', function (e) {
    e.stopPropagation()
    var info = __nctPageInfo()
    if (!info || !__nctContent) return
    if (info.type === 'song') {
      __nctContent.openQualityDropdown(fab, info.key, null, null)
    } else {
      __nctContent.downloadPlaylist(info.key)
    }
  })
  document.body.appendChild(fab)

  // Nuxt đổi trang không tải lại → kiểm tra định kỳ:
  // có nút ↓ gốc thì đánh dấu nó và ẩn FAB; không có thì hiện FAB
  var lastPath = null
  setInterval(function () {
    // content.js chèn nút tải của thanh phát nhạc vào trong .music-info (khối tên bài) → dời ra
    // ngay trước nút Play để chiếm chỗ riêng trong hàng flex
    var pbtn = document.querySelector('.music-info > .nct-player-download-btn')
    var pwrap = pbtn && pbtn.closest('.music-info-wrap')
    if (pwrap) pwrap.insertBefore(pbtn, pwrap.querySelector('.play-btn-simple'))

    var info = __nctPageInfo()
    var native = info ? nativeDownloadButton() : null
    if (native && !native.classList.contains('nct-app-hijacked')) native.classList.add('nct-app-hijacked')
    fab.style.display = info && !native ? '' : 'none'
    if (location.pathname === lastPath) return
    lastPath = location.pathname
    fab.title = info && info.type === 'playlist' ? __nctText('fabPlaylist') : __nctText('fab')
    fab.setAttribute('aria-label', fab.title)
    if (__nctContent) __nctContent.closeQualityDropdown()
  }, 700)
}
