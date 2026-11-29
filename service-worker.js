// Cross-browser compatibility
if (typeof browser === 'undefined') {
  var browser = chrome
}

// Service Worker cho NhacCuaTui Downloader Extension
class NctServiceWorker {
  constructor() {
    this.pendingDownloadData = null // Lưu trữ dữ liệu tạm thời cho download popup
    this.activeDownloads = new Map() // downloadId → { tabId, filename, blobUrl? }
    this.tagJobs = new Map() // jobId → trackInfo (đang tải để ghi metadata)
    this.creatingOffscreen = null
    this.setupMessageHandlers()
    this.setupDownloadHandlers()
    this.setupUpdateHandlers()
  }

  setupMessageHandlers() {
    browser.runtime.onMessage.addListener((message, sender, sendResponse) => {
      if (message.target === 'nct-offscreen') return false // message dành cho offscreen document
      if (message.action === 'nct_tag_progress') {
        const trackInfo = this.tagJobs.get(message.jobId)
        if (trackInfo) this.broadcastProgress(null, Math.min(99, message.progress), trackInfo)
        return false
      }
      if (message.action === 'download_song') {
        this.downloadSong(message.data, sender).then((result) => {
          sendResponse(result)
        })
        return true // Giữ kênh message mở cho async response
      } else if (message.action === 'download_album' || message.action === 'download_playlist') {
        this.downloadAlbum(message.data)
        sendResponse({ success: true })
        return true
      } else if (message.action === 'open_popup') {
        this.openDownloadPopup(message.data)
        sendResponse({ success: true })
        return true
      } else if (message.action === 'get_popup_data') {
        sendResponse({
          success: true,
          data: this.pendingDownloadData,
        })
        return true
      } else if (message.action === 'clear_popup_data') {
        this.pendingDownloadData = null
        sendResponse({ success: true })
        return true
      } else if (message.action === 'download_lyric') {
        this.downloadLyric(message.data, sender).then((result) => {
          sendResponse(result)
        })
        return true
      } else if (message.action === 'get_lyric') {
        this.getLyric(message.songKey).then((result) => {
          sendResponse(result)
        })
        return true
      } else if (message.action === 'open_changelog') {
        browser.tabs.create({
          url: browser.runtime.getURL('changelog.html'),
        })
        sendResponse({ success: true })
        return false
      }
      return true
    })
  }

  setupUpdateHandlers() {
    browser.runtime.onInstalled.addListener(async (details) => {
      if (details.reason === 'update') {
        try {
          const currentVersion = browser.runtime.getManifest().version
          const previousVersion = details.previousVersion

          // Chỉ tự động mở trang changelog khi cập nhật lên phiên bản mới
          if (previousVersion !== currentVersion) {
            const stored = await browser.storage.local.get('last_seen_changelog_version')
            if (stored.last_seen_changelog_version !== currentVersion) {
              await browser.storage.local.set({ last_seen_changelog_version: currentVersion })
              browser.tabs.create({
                url: browser.runtime.getURL('changelog.html'),
              })
            }
          }
        } catch (err) {
          console.error('Lỗi khi mở trang changelog khi update:', err)
        }
      }
    })
  }

  setupDownloadHandlers() {
    // Theo dõi tiến trình download thực tế
    browser.downloads.onChanged.addListener((downloadDelta) => {
      const trackInfo = this.activeDownloads.get(downloadDelta.id)
      if (!trackInfo) return

      // Theo dõi bytesReceived để cập nhật progress
      if (downloadDelta.bytesReceived) {
        browser.downloads.search({ id: downloadDelta.id }, (results) => {
          if (results && results[0]) {
            const item = results[0]
            const progress =
              item.totalBytes > 0
                ? Math.round((item.bytesReceived / item.totalBytes) * 100)
                : -1 // -1 = indeterminate
            this.broadcastProgress(downloadDelta.id, progress, trackInfo)
          }
        })
      }

      // Theo dõi trạng thái hoàn tất hoặc lỗi
      if (downloadDelta.state) {
        if (downloadDelta.state.current === 'complete') {
          this.broadcastComplete(downloadDelta.id, trackInfo)
          this.activeDownloads.delete(downloadDelta.id)
          this.revokeBlob(trackInfo.blobUrl)
        } else if (downloadDelta.state.current === 'interrupted') {
          const errorMsg = downloadDelta.error
            ? downloadDelta.error.current
            : 'Download bị gián đoạn'
          this.broadcastError(downloadDelta.id, errorMsg, trackInfo)
          this.activeDownloads.delete(downloadDelta.id)
          this.revokeBlob(trackInfo.blobUrl)
        }
      }
    })
  }

  // Gửi message tới cả extension pages (popup) và content scripts (tab)
  broadcast(msg, trackInfo = {}) {
    // Gửi tới extension pages (download-popup)
    browser.runtime.sendMessage(msg).catch(() => {})

    // Gửi tới content script trong tab nếu có tabId
    if (trackInfo.tabId) {
      browser.tabs.sendMessage(trackInfo.tabId, msg).catch(() => {})
    }
  }

  broadcastProgress(downloadId, progress, trackInfo) {
    this.broadcast(
      {
        action: 'download_progress',
        downloadId,
        progress,
        filename: trackInfo.filename,
        rowId: trackInfo.rowId ?? null,
      },
      trackInfo
    )
  }

  broadcastComplete(downloadId, trackInfo) {
    this.broadcast(
      {
        action: 'download_complete',
        downloadId,
        filename: trackInfo.filename,
        rowId: trackInfo.rowId ?? null,
      },
      trackInfo
    )
  }

  broadcastError(downloadId, error, trackInfo) {
    this.broadcast(
      {
        action: 'download_error',
        downloadId,
        error,
        filename: trackInfo.filename,
        rowId: trackInfo.rowId ?? null,
      },
      trackInfo
    )
  }

  async downloadSong(songData, sender) {
    try {
      const downloadId = await this.downloadOne({
        url: songData.url,
        filename: songData.filename,
        quality: songData.quality,
        songKey: songData.songKey,
        tabId: sender?.tab?.id,
        rowId: songData.rowId ?? null,
      })
      return { success: true, downloadId }
    } catch (error) {
      console.error('NCT Download error:', error)
      return { success: false, error: error.message }
    }
  }

  async downloadAlbum(albumData) {
    try {
      const { songs, albumName } = albumData
      const folder = this.sanitizeFolderName(albumName || 'NhacCuaTui')

      // Tuần tự từng bài để không giữ quá nhiều file trong bộ nhớ khi ghi metadata
      for (const song of songs) {
        try {
          await this.downloadOne({
            url: song.url,
            filename: song.filename.replace(/\.(mp3|flac|m4a)$/i, ''),
            quality: song.quality,
            songKey: song.key || song.songKey,
            folder,
          })
        } catch (error) {
          console.error('Lỗi khi tải bài hát:', song.filename, error)
        }
      }
    } catch (error) {
      console.error('Lỗi tải album/playlist NCT:', error)
    }
  }

  // --- Tải 1 bài: ghi metadata nếu được, nếu lỗi thì tải thẳng như cũ; kèm .lrc nếu bật ---
  async downloadOne({ url, filename, quality, songKey, tabId = null, folder = '', rowId = null }) {
    if (!url) throw new Error('Thiếu link tải')

    let extension = 'mp3'
    if (quality === 'lossless' || url.includes('.flac')) {
      extension = 'flac'
    } else if (url.includes('.m4a')) {
      extension = 'm4a'
    }

    let sanitized = this.sanitizeFilename(`${filename}.${extension}`)
    const trackInfo = { tabId, filename: sanitized, rowId }
    const settings = await this.getSettings()
    const validKey = songKey && !String(songKey).startsWith('dom_')

    // Lấy lyric 1 lần, dùng cho cả file .lrc lẫn tag bên trong file nhạc
    const lyricPromise = validKey && (settings.autoLrc || settings.fullMeta)
      ? this.getLyricContent(songKey)
      : Promise.resolve('')

    let downloadId = null
    if (settings.fullMeta && validKey && extension !== 'm4a') {
      try {
        const tagged = await this.downloadTagged({ url, extension, songKey, sanitized, folder, trackInfo, lyricPromise })
        if (tagged) {
          downloadId = tagged.downloadId
          sanitized = tagged.filename
        }
      } catch (e) {
        console.warn('Không ghi được metadata, chuyển sang tải trực tiếp:', e)
      }
    }

    if (downloadId == null) {
      const separator = url.includes('?') ? '&' : '?'
      const downloadUrl = `${url}${separator}filename=${encodeURIComponent(sanitized)}`
      downloadId = await browser.downloads.download({
        url: downloadUrl,
        filename: folder ? `${folder}/${sanitized}` : sanitized,
        saveAs: false,
      })
      this.activeDownloads.set(downloadId, trackInfo)
    }

    if (settings.autoLrc && validKey) {
      this.saveCompanionLrc(lyricPromise, sanitized, folder, downloadId).catch(() => {})
    }

    return downloadId
  }

  async getSettings() {
    try {
      const s = await browser.storage.local.get(['nct_auto_lrc', 'nct_full_meta'])
      return { autoLrc: s.nct_auto_lrc !== false, fullMeta: s.nct_full_meta !== false } // mặc định bật cả hai
    } catch (e) {
      return { autoLrc: true, fullMeta: true }
    }
  }

  // --- Ghi metadata: offscreen document tải file + ảnh bìa, ghi tag, trả về blob URL ---
  async downloadTagged({ url, extension, songKey, sanitized, folder, trackInfo, lyricPromise }) {
    if (!(await this.ensureOffscreen())) return null

    const [metaRes, lyric] = await Promise.all([this.queryNctTab({ action: 'get_song_meta', songKey }), lyricPromise])
    const meta = metaRes?.success ? metaRes.data : null
    if (!meta) return null

    const jobId = crypto.randomUUID()
    this.tagJobs.set(jobId, trackInfo)
    this.broadcastProgress(null, -1, trackInfo)

    let res
    try {
      res = await browser.runtime.sendMessage({
        target: 'nct-offscreen',
        action: 'build_tagged',
        jobId,
        url,
        format: extension,
        tags: this.buildTags(meta, lyric),
        coverUrls: [meta.coverUrl, meta.coverUrlSmall].filter(Boolean),
      })
    } finally {
      this.tagJobs.delete(jobId)
    }
    if (!res?.success) throw new Error(res?.error || 'Ghi metadata thất bại')

    // Đặt đúng đuôi theo dữ liệu thực tế (vd: chọn Lossless nhưng NCT chỉ trả về MP3)
    let filename = sanitized
    if (res.format && res.format !== extension) {
      filename = sanitized.replace(/\.[^.]+$/, `.${res.format}`)
    }
    trackInfo.filename = filename

    try {
      const downloadId = await browser.downloads.download({
        url: res.blobUrl,
        filename: folder ? `${folder}/${filename}` : filename,
        saveAs: false,
      })
      this.activeDownloads.set(downloadId, { ...trackInfo, blobUrl: res.blobUrl })
      return { downloadId, filename }
    } catch (e) {
      this.revokeBlob(res.blobUrl)
      throw e
    }
  }

  buildTags(meta, lyric) {
    let year = ''
    if (meta.releaseDate) {
      const d = new Date(Number(meta.releaseDate) + 7 * 3600 * 1000) // giờ Việt Nam
      if (!isNaN(d)) year = String(d.getUTCFullYear())
    }
    return {
      title: meta.title,
      artist: meta.artist,
      album: meta.album,
      albumArtist: meta.albumArtist,
      year,
      genre: meta.genre,
      publisher: meta.publisher,
      url: meta.link,
      lyrics: lyric || '',
    }
  }

  async ensureOffscreen() {
    if (!browser.offscreen?.createDocument) return false // Firefox: không có offscreen API
    try {
      if (browser.runtime.getContexts) {
        const ctx = await browser.runtime.getContexts({ contextTypes: ['OFFSCREEN_DOCUMENT'] })
        if (ctx && ctx.length > 0) return true
      }
    } catch (e) {}

    if (!this.creatingOffscreen) {
      this.creatingOffscreen = browser.offscreen
        .createDocument({
          url: 'offscreen.html',
          reasons: ['BLOBS'],
          justification: 'Ghi thông tin bài hát (metadata) vào file nhạc trước khi lưu',
        })
        .catch((e) => {
          if (!/single offscreen/i.test(e?.message || '')) throw e
        })
        .finally(() => {
          this.creatingOffscreen = null
        })
    }
    try {
      await this.creatingOffscreen
      return true
    } catch (e) {
      console.warn('Không tạo được offscreen document:', e)
      return false
    }
  }

  revokeBlob(blobUrl) {
    if (!blobUrl) return
    browser.runtime.sendMessage({ target: 'nct-offscreen', action: 'revoke_blob', blobUrl }).catch(() => {})
  }

  openDownloadPopup(data) {
    try {
      this.pendingDownloadData = {
        songs: data.songs || [],
        title: data.title || 'NhacCuaTui Download Manager',
        type: data.type || 'playlist',
        albumName: data.albumName || '',
        timestamp: Date.now(),
      }

      browser.windows.create({
        url: browser.runtime.getURL('download-popup.html'),
        type: 'popup',
        width: Math.min(data.width || 1200, 1920),
        height: Math.min(data.height || 800, 1080),
        focused: true,
      })
    } catch (error) {
      console.error('Lỗi mở popup download manager:', error)
    }
  }

  sanitizeFilename(filename) {
    const lastDot = filename.lastIndexOf('.')
    const ext = lastDot !== -1 ? filename.slice(lastDot) : ''
    let name = lastDot !== -1 ? filename.slice(0, lastDot) : filename

    // Thay ký tự đặc biệt không hợp lệ trên Windows/Linux/Mac
    name = name
      .replace(/[<>:"/\\|?*]/g, '_')
      .replace(/\s+/g, ' ')
      .trim()
      .replace(/^\.+|\.+$/g, '')

    if (name.length > 200) {
      name = name.slice(0, 200).trim()
    }

    return (name || 'song') + ext
  }

  sanitizeFolderName(folder) {
    return folder
      .replace(/[<>:"/\\|?*]/g, '_')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 150) || 'NhacCuaTui'
  }

  async downloadLyric(lyricData, sender) {
    try {
      const { content, filename, format = 'lrc' } = lyricData
      const ext = format === 'txt' ? 'txt' : 'lrc'
      const sanitized = this.sanitizeFilename(`${filename}.${ext}`)
      const dataUrl = this.lyricDataUrl(content, ext)

      const downloadId = await browser.downloads.download({
        url: dataUrl,
        filename: sanitized,
        saveAs: false,
      })

      this.activeDownloads.set(downloadId, {
        tabId: sender?.tab?.id,
        filename: sanitized,
      })

      return { success: true, downloadId }
    } catch (error) {
      console.error('Download lyric error:', error)
      return { success: false, error: error.message }
    }
  }

  // Với MIME text/plain, Chrome tự đổi đuôi .lrc thành .txt → dùng octet-stream cho .lrc
  lyricDataUrl(content, ext) {
    const mime = ext === 'txt' ? 'text/plain' : 'application/octet-stream'
    return `data:${mime};charset=utf-8,${encodeURIComponent(content)}`
  }

  async getLyricContent(songKey) {
    try {
      const res = await this.getLyric(songKey)
      return res?.success ? (res.data?.lrc || res.data?.plain || '').trim() : ''
    } catch (e) {
      return ''
    }
  }

  // Tải file .lrc cùng tên với file nhạc vừa tải (vd: "Bài - Ca sĩ.flac" → "Bài - Ca sĩ.lrc").
  // Lỗi hoặc bài không có lời thì bỏ qua lặng lẽ, không ảnh hưởng việc tải nhạc.
  async saveCompanionLrc(lyricPromise, audioFilename, folder = '', audioDownloadId = null) {
    const content = await lyricPromise
    if (!content) return { success: false, error: 'no_lyric' }

    // Chrome có thể đổi tên file nhạc khi trùng ("Bài (2).flac") → lấy tên thật để .lrc khớp
    const finalName = audioDownloadId != null
      ? await this.getFinalFilename(audioDownloadId, audioFilename)
      : audioFilename
    const lastDot = finalName.lastIndexOf('.')
    const baseName = lastDot !== -1 ? finalName.slice(0, lastDot) : finalName
    const lrcName = `${baseName}.lrc`
    const dataUrl = this.lyricDataUrl(content, 'lrc')

    const downloadId = await browser.downloads.download({
      url: dataUrl,
      filename: folder ? `${folder}/${lrcName}` : lrcName,
      conflictAction: 'overwrite',
      saveAs: false,
    })
    return { success: true, downloadId }
  }

  // Tên file (không kèm thư mục) mà Chrome đã chọn cho một download; chờ tối đa ~5 giây
  async getFinalFilename(downloadId, fallback) {
    for (let i = 0; i < 20; i++) {
      try {
        const [item] = await browser.downloads.search({ id: downloadId })
        const name = (item?.filename || '').split(/[\\/]/).pop()
        if (name) return name
      } catch (e) {}
      await new Promise((r) => setTimeout(r, 250))
    }
    return fallback
  }

  decryptTimedLyric(hexData, key = 'Lyr1cjust4nct') {
    if (!hexData || typeof hexData !== 'string') return ''
    const cleanHex = hexData.trim()
    if (cleanHex.includes('[') && cleanHex.includes(']')) return cleanHex
    if (!/^[0-9a-fA-F]+$/.test(cleanHex)) return ''

    try {
      const bytes = new Uint8Array(cleanHex.length / 2)
      for (let i = 0; i < cleanHex.length; i += 2) {
        bytes[i / 2] = parseInt(cleanHex.substr(i, 2), 16)
      }

      const s = new Uint8Array(256)
      for (let i = 0; i < 256; i++) s[i] = i
      let j = 0
      const keyLen = key.length
      for (let i = 0; i < 256; i++) {
        j = (j + s[i] + key.charCodeAt(i % keyLen)) % 256
        const tmp = s[i]
        s[i] = s[j]
        s[j] = tmp
      }

      let i = 0
      j = 0
      const out = new Uint8Array(bytes.length)
      for (let y = 0; y < bytes.length; y++) {
        i = (i + 1) % 256
        j = (j + s[i]) % 256
        const tmp = s[i]
        s[i] = s[j]
        s[j] = tmp
        out[y] = bytes[y] ^ s[(s[i] + s[j]) % 256]
      }

      return new TextDecoder('utf-8').decode(out)
    } catch (e) {
      return ''
    }
  }

  parsePlainLyricFromLrc(lrc) {
    if (!lrc) return ''
    return lrc
      .split(/\r?\n/)
      .map((line) => line.replace(/\[\d{2}:\d{2}(?:\.\d{2,3})?\]/g, '').trim())
      .filter(
        (line) =>
          line &&
          !line.startsWith('[ti:') &&
          !line.startsWith('[ar:') &&
          !line.startsWith('[al:') &&
          !line.startsWith('[id:') &&
          !line.startsWith('[by:')
      )
      .join('\n')
  }

  async getLyric(songKey) {
    const res = await this.queryNctTab({ action: 'get_lyric', songKey })
    if (!res.success && res.error === 'no_tab') {
      return { success: false, error: 'Không tìm thấy tab NhacCuaTui để lấy lời bài hát' }
    }
    return res
  }

  // Gửi yêu cầu tới content script của các tab NhacCuaTui, lấy kết quả hợp lệ đầu tiên
  async queryNctTab(message) {
    try {
      const tabs = await browser.tabs.query({ url: '*://*.nhaccuatui.com/*' })
      for (const tab of tabs || []) {
        try {
          const tabRes = await browser.tabs.sendMessage(tab.id, message)
          if (tabRes && tabRes.success && tabRes.data) return tabRes
        } catch (e) {}
      }
      return { success: false, error: 'no_tab' }
    } catch (error) {
      return { success: false, error: error.message }
    }
  }
}

// Khởi tạo service worker
new NctServiceWorker()
