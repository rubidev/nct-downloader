// Cross-browser compatibility
if (typeof browser === 'undefined') {
  var browser = chrome
}

// i18n helper
const i18n = (key, ...subs) => {
  try {
    const msg = browser.i18n.getMessage(key, subs.length ? subs : undefined)
    return msg || key
  } catch (e) {
    return key
  }
}

class NctDownloadPopupManager {
  constructor() {
    this.songs = []
    this.albumName = 'NhacCuaTui'
    this.activeDownloads = new Map() // filename -> element / state
    this.sessionId = Math.random().toString(36).slice(2, 10) // phân biệt nhiều cửa sổ Download Manager

    this.tableBody = document.getElementById('song-table-body')
    this.emptyState = document.getElementById('empty-state')
    this.checkAllBox = document.getElementById('check-all')
    this.selectedCountEl = document.getElementById('selected-count')
    this.globalQualitySelect = document.getElementById('global-quality')
    this.btnStartDownload = document.getElementById('btn-start-download')
    this.btnCopyAll = document.getElementById('btn-copy-all')
    this.btnDownloadAllLyrics = document.getElementById('btn-download-all-lyrics')
    this.lyricModal = document.getElementById('popup-lyric-modal')
    this.albumTitleEl = document.getElementById('album-title')
    this.albumSubtitleEl = document.getElementById('album-subtitle')

    this.currentModalSong = null
    this.currentModalLrc = ''
    this.currentModalPlain = ''
    this.activeModalTab = 'lrc'

    this.init()
  }

  async init() {
    this.applyI18n()
    this.setupListeners()
    this.setupLyricModalListeners()
    await this.loadData()
  }

  applyI18n() {
    document.querySelectorAll('[data-i18n]').forEach((el) => {
      const key = el.getAttribute('data-i18n')
      const msg = i18n(key)
      if (msg && msg !== key) {
        el.textContent = msg
      }
    })
    document.querySelectorAll('[data-i18n-title]').forEach((el) => {
      const key = el.getAttribute('data-i18n-title')
      const msg = i18n(key)
      if (msg && msg !== key) el.setAttribute('title', msg)
    })
    const titleKey = document.querySelector('title[data-i18n]')?.getAttribute('data-i18n')
    if (titleKey) {
      const msg = i18n(titleKey)
      if (msg && msg !== titleKey) document.title = msg
    }
  }

  async loadData() {
    try {
      const response = await browser.runtime.sendMessage({ action: 'get_popup_data' })
      if (response && response.success && response.data) {
        const { songs, title, albumName } = response.data
        this.songs = songs || []
        this.albumName = albumName || title || 'NhacCuaTui'

        if (this.albumTitleEl) this.albumTitleEl.textContent = this.albumName
        if (this.albumSubtitleEl)
          this.albumSubtitleEl.textContent = i18n('popupSongCount', String(this.songs.length))

        this.renderTable()
      } else {
        this.showEmptyState()
      }
    } catch (e) {
      console.error('Lỗi khi lấy dữ liệu popup:', e)
      this.showEmptyState()
    }
  }

  setupListeners() {
    // Check all toggle
    this.checkAllBox.addEventListener('change', (e) => {
      const checked = e.target.checked
      const itemBoxes = this.tableBody.querySelectorAll('.song-check')
      itemBoxes.forEach((cb) => (cb.checked = checked))
      this.updateSelectedCount()
    })

    // Global quality change
    this.globalQualitySelect.addEventListener('change', (e) => {
      const val = e.target.value
      const rowSelects = this.tableBody.querySelectorAll('.row-quality')
      rowSelects.forEach((sel) => (sel.value = val))
    })

    // Copy all selected links
    this.btnCopyAll?.addEventListener('click', () => this.copyAllLinks())

    // Download all lyrics
    this.btnDownloadAllLyrics?.addEventListener('click', () => {
      this.downloadAllLyrics()
    })

    // Start download batch
    this.btnStartDownload.addEventListener('click', () => {
      this.startBatchDownload()
    })

    // Lắng nghe progress / complete từ service worker
    browser.runtime.onMessage.addListener((message) => {
      if (message.action === 'download_progress') {
        this.updateSongProgress(message.filename, message.progress, message.rowId)
      } else if (message.action === 'download_complete') {
        this.updateSongComplete(message.filename, message.rowId)
      } else if (message.action === 'download_error') {
        this.updateSongError(message.filename, message.error, message.rowId)
      }
    })
  }

  renderTable() {
    if (this.songs.length === 0) {
      this.showEmptyState()
      return
    }

    this.emptyState.style.display = 'none'
    this.tableBody.innerHTML = ''

    this.songs.forEach((song, idx) => {
      const tr = document.createElement('tr')
      tr.id = `song-row-${idx}`
      tr.dataset.songIndex = idx

      const filename = `${song.title} - ${song.artist}`
      tr.dataset.filename = filename

      tr.innerHTML = `
        <td class="col-check">
          <input type="checkbox" class="song-check" checked data-idx="${idx}" />
        </td>
        <td class="col-idx">${idx + 1}</td>
        <td class="col-thumb">
          ${song.image
            ? `<img class="song-thumb" src="${this.escapeHtml(song.image)}" alt="" loading="lazy" onerror="this.style.display='none';this.nextElementSibling.style.display='flex'" /><div class="song-thumb-placeholder" style="display:none"><svg class="md-icon" viewBox="0 0 24 24"><path d="M12 3v10.55c-.59-.34-1.27-.55-2-.55-2.21 0-4 1.79-4 4s1.79 4 4 4 4-1.79 4-4V7h4V3h-6z"/></svg></div>`
            : `<div class="song-thumb-placeholder"><svg class="md-icon" viewBox="0 0 24 24"><path d="M12 3v10.55c-.59-.34-1.27-.55-2-.55-2.21 0-4 1.79-4 4s1.79 4 4 4 4-1.79 4-4V7h4V3h-6z"/></svg></div>`
          }
        </td>
        <td>
          <div class="col-info">
            <span class="title">${this.escapeHtml(song.title)}</span>
            <span class="artist">${this.escapeHtml(song.artist)}</span>
          </div>
        </td>
        <td class="col-quality">
          <select class="quality-select row-quality" data-idx="${idx}">
            <option value="lossless">Lossless</option>
            <option value="320">320k</option>
            <option value="128">128k</option>
          </select>
        </td>
        <td class="col-status">
          <span class="status-badge" id="status-${idx}">${i18n('popupStatusReady')}</span>
          <div class="progress-bar-wrap" id="prog-wrap-${idx}" style="display: none;">
            <div class="progress-bar-fill" id="prog-fill-${idx}"></div>
          </div>
        </td>
        <td class="col-action">
          <div class="action-buttons">
            <button class="btn-copy-link" data-idx="${idx}" title="${i18n('btnCopyLink')}">
              <svg class="md-icon" viewBox="0 0 24 24"><path d="M3.9 12c0-1.71 1.39-3.1 3.1-3.1h4V7H7c-2.76 0-5 2.24-5 5s2.24 5 5 5h4v-1.9H7c-1.71 0-3.1-1.39-3.1-3.1zM8 13h8v-2H8v2zm9-6h-4v1.9h4c1.71 0 3.1 1.39 3.1 3.1s-1.39 3.1-3.1 3.1h-4V17h4c2.76 0 5-2.24 5-5s-2.24-5-5-5z"/></svg>
            </button>
            <button class="btn-row-lyric" data-idx="${idx}" title="${i18n('actionViewLyric')}">
              <svg class="md-icon" viewBox="0 0 24 24"><path d="M14 17H4v2h10v-2zm6-8H4v2h16V9zM4 15h16v-2H4v2zM4 5v2h16V5H4z"/></svg>
            </button>
            <button class="btn-row-download" data-idx="${idx}" title="${i18n('btnDownload')}">
              <svg class="md-icon" viewBox="0 0 24 24"><path d="M5 20h14v-2H5v2zM19 9h-4V3H9v6H5l7 7 7-7z"/></svg>
            </button>
          </div>
        </td>
      `

      // Copy link button
      tr.querySelector('.btn-copy-link').addEventListener('click', (e) => {
        this.copyRowLink(idx, e.currentTarget)
      })

      // Lyric modal button
      tr.querySelector('.btn-row-lyric').addEventListener('click', () => {
        this.openLyricModal(idx)
      })

      // Download btn
      tr.querySelector('.btn-row-download').addEventListener('click', () => {
        this.downloadSingleRow(idx)
      })

      // Lắng nghe checkbox
      tr.querySelector('.song-check').addEventListener('change', () => {
        this.updateSelectedCount()
      })

      this.tableBody.appendChild(tr)
    })

    this.updateSelectedCount()
  }

  showEmptyState() {
    this.tableBody.innerHTML = ''
    this.emptyState.style.display = 'block'
    this.selectedCountEl.textContent = i18n('popupSelectedCount', '0', '0')
    this.btnStartDownload.disabled = true
  }

  updateSelectedCount() {
    const checkedBoxes = this.tableBody.querySelectorAll('.song-check:checked')
    const total = this.tableBody.querySelectorAll('.song-check').length
    this.selectedCountEl.textContent = i18n('popupSelectedCount', String(checkedBoxes.length), String(total))
    this.btnStartDownload.disabled = checkedBoxes.length === 0
    this.checkAllBox.checked = checkedBoxes.length === total && total > 0
  }

  async copyRowLink(idx, btn) {
    const song = this.songs[idx]
    if (!song) return

    const qualitySelect = document.querySelector(`.row-quality[data-idx="${idx}"]`)
    const quality = qualitySelect?.value || 'lossless'
    const url = song.qualityUrls?.[quality] || song.qualityUrls?.['320'] || song.qualityUrls?.['128'] || song.url || ''

    if (!url) {
      btn.title = i18n('popupStatusNoLink')
      return
    }

    await this.copyToClipboard(url)
    const origHTML = btn.innerHTML
    btn.innerHTML = `<svg class="md-icon" viewBox="0 0 24 24"><path d="M9 16.17L4.83 12l-1.42 1.41L9 19 21 7l-1.41-1.41z"/></svg>`
    btn.classList.add('copied')
    btn.title = i18n('btnCopyLinkDone')
    setTimeout(() => {
      btn.innerHTML = origHTML
      btn.classList.remove('copied')
      btn.title = i18n('btnCopyLink')
    }, 1800)
  }

  async copyAllLinks() {
    const checkedBoxes = this.tableBody.querySelectorAll('.song-check:checked')
    if (checkedBoxes.length === 0) return

    const quality = this.globalQualitySelect?.value || 'lossless'
    const links = []

    checkedBoxes.forEach((cb) => {
      const idx = parseInt(cb.getAttribute('data-idx'), 10)
      const song = this.songs[idx]
      if (!song) return
      const url = song.qualityUrls?.[quality] || song.qualityUrls?.['320'] || song.qualityUrls?.['128'] || song.url || ''
      if (url) links.push(url)
    })

    if (links.length === 0) return

    await this.copyToClipboard(links.join('\n'))

    const btn = this.btnCopyAll
    const origHTML = btn.innerHTML
    btn.innerHTML = `<svg class="md-icon" viewBox="0 0 24 24"><path d="M9 16.17L4.83 12l-1.42 1.41L9 19 21 7l-1.41-1.41z"/></svg> ${i18n('btnCopyLinkDone')} (${links.length})`
    btn.disabled = true
    setTimeout(() => {
      btn.innerHTML = origHTML
      btn.disabled = false
    }, 2000)
  }

  async copyToClipboard(text) {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text)
    } else {
      const ta = document.createElement('textarea')
      ta.value = text
      document.body.appendChild(ta)
      ta.select()
      document.execCommand('copy')
      ta.remove()
    }
  }

  async downloadSingleRow(idx) {
    const song = this.songs[idx]
    if (!song) return

    const qualitySelect = document.querySelector(`.row-quality[data-idx="${idx}"]`)
    const quality = qualitySelect ? qualitySelect.value : 'lossless'
    const statusEl = document.getElementById(`status-${idx}`)
    const progWrap = document.getElementById(`prog-wrap-${idx}`)

    statusEl.className = 'status-badge downloading'
    statusEl.textContent = i18n('popupStatusConnecting')
    if (progWrap) progWrap.style.display = 'block'

    // Lấy url từ qualityUrls có sẵn hoặc url fallback
    let url = song.qualityUrls?.[quality] || song.qualityUrls?.['320'] || song.qualityUrls?.['128'] || song.url

    const filename = `${song.title} - ${song.artist}`

    if (!url) {
      statusEl.className = 'status-badge error'
      statusEl.textContent = i18n('popupStatusNoLink')
      return
    }

    try {
      const res = await browser.runtime.sendMessage({
        action: 'download_song',
        data: {
          url,
          filename,
          quality,
          songKey: song.key || song.songKey,
          rowId: `${this.sessionId}:${idx}`,
        },
      })

      if (!res || !res.success) {
        statusEl.className = 'status-badge error'
        statusEl.textContent = i18n('toastDownloadError', filename)
      }
    } catch (e) {
      statusEl.className = 'status-badge error'
      statusEl.textContent = e.message
    }
  }

  async startBatchDownload() {
    const checkedRows = this.tableBody.querySelectorAll('.song-check:checked')
    if (checkedRows.length === 0) return

    this.btnStartDownload.disabled = true
    const origHTML = this.btnStartDownload.innerHTML
    this.btnStartDownload.textContent = i18n('popupStatusProcessing')

    for (const cb of checkedRows) {
      const idx = parseInt(cb.getAttribute('data-idx'), 10)
      await this.downloadSingleRow(idx)
      // Delay nhỏ giữa các bài để tránh spam
      await new Promise((r) => setTimeout(r, 600))
    }

    this.btnStartDownload.disabled = false
    this.btnStartDownload.innerHTML = origHTML
  }

  findRow(filename, rowId) {
    if (rowId) {
      const [session, idx] = String(rowId).split(':')
      if (session !== this.sessionId) return null // lượt tải của cửa sổ khác
      return this.tableBody?.querySelector(`tr[data-song-index="${idx}"]`) || null
    }
    return this.findRowByFilename(filename)
  }

  // Chuẩn hoá giống sanitizeFilename của service worker (ký tự cấm → "_", gộp khoảng trắng)
  normalizeName(name) {
    return String(name || '')
      .replace(/\.(mp3|flac|m4a|lrc|txt)$/i, '')
      .replace(/[<>:"/\\|?*]/g, '_')
      .replace(/\s+/g, ' ')
      .trim()
      .replace(/^\.+|\.+$/g, '')
      .slice(0, 200)
      .trim()
      .toLowerCase()
  }

  findRowByFilename(filename) {
    if (!filename) return null
    const clean = this.normalizeName(filename)
    const rows = this.tableBody ? this.tableBody.querySelectorAll('tr[data-song-index]') : []
    for (const row of rows) {
      if (this.normalizeName(row.dataset.filename) === clean) return row
    }
    return null
  }

  updateSongProgress(filename, progress, rowId) {
    const row = this.findRow(filename, rowId)
    if (!row) return

    const idx = row.dataset.songIndex
    const statusEl = document.getElementById(`status-${idx}`)
    const progFill = document.getElementById(`prog-fill-${idx}`)
    const progWrap = document.getElementById(`prog-wrap-${idx}`)

    if (progWrap) progWrap.style.display = 'block'
    if (statusEl) {
      statusEl.className = 'status-badge downloading'
      statusEl.textContent = progress >= 0 ? i18n('popupDownloading', String(progress)) : i18n('popupStatusProcessing')
    }
    if (progFill && progress >= 0) {
      progFill.style.width = `${progress}%`
    }
  }

  updateSongComplete(filename, rowId) {
    const row = this.findRow(filename, rowId)
    if (!row) return

    const idx = row.dataset.songIndex
    const statusEl = document.getElementById(`status-${idx}`)
    const progWrap = document.getElementById(`prog-wrap-${idx}`)
    const progFill = document.getElementById(`prog-fill-${idx}`)

    if (statusEl) {
      statusEl.className = 'status-badge completed'
      statusEl.textContent = i18n('popupStatusDone')
    }
    if (progFill) progFill.style.width = '100%'
    if (progWrap) {
      setTimeout(() => (progWrap.style.display = 'none'), 2000)
    }
  }

  updateSongError(filename, error, rowId) {
    const row = this.findRow(filename, rowId)
    if (!row) return

    const idx = row.dataset.songIndex
    const statusEl = document.getElementById(`status-${idx}`)
    if (statusEl) {
      statusEl.className = 'status-badge error'
      statusEl.textContent = error || i18n('errorTimeout')
    }
  }

  setupLyricModalListeners() {
    const modal = this.lyricModal
    if (!modal) return

    const closeBtn = document.getElementById('btn-close-modal')
    const tabLrc = document.getElementById('modal-tab-lrc')
    const tabPlain = document.getElementById('modal-tab-plain')
    const copyBtn = document.getElementById('modal-btn-copy')
    const dlLrcBtn = document.getElementById('modal-btn-dl-lrc')
    const dlTxtBtn = document.getElementById('modal-btn-dl-txt')

    const closeModal = () => {
      modal.style.display = 'none'
    }

    closeBtn?.addEventListener('click', closeModal)
    modal.addEventListener('click', (e) => {
      if (e.target === modal) closeModal()
    })

    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && modal.style.display !== 'none') {
        closeModal()
      }
    })

    tabLrc?.addEventListener('click', () => {
      tabLrc.classList.add('active')
      tabPlain?.classList.remove('active')
      this.activeModalTab = 'lrc'
      this.renderModalContent()
    })

    tabPlain?.addEventListener('click', () => {
      tabPlain.classList.add('active')
      tabLrc?.classList.remove('active')
      this.activeModalTab = 'plain'
      this.renderModalContent()
    })

    copyBtn?.addEventListener('click', async () => {
      const text = this.activeModalTab === 'lrc'
        ? (this.currentModalLrc || this.currentModalPlain)
        : (this.currentModalPlain || this.currentModalLrc)
      if (!text) return
      await this.copyToClipboard(text)

      const origText = copyBtn.textContent
      copyBtn.textContent = i18n('lyricCopied')
      copyBtn.classList.add('copied')
      setTimeout(() => {
        copyBtn.textContent = origText
        copyBtn.classList.remove('copied')
      }, 1500)
    })

    dlLrcBtn?.addEventListener('click', async () => {
      if (!this.currentModalSong) return
      const filename = `${this.currentModalSong.title} - ${this.currentModalSong.artist}`
      const content = this.currentModalLrc || this.currentModalPlain
      if (!content) return
      await browser.runtime.sendMessage({
        action: 'download_lyric',
        data: { content, filename, format: 'lrc' },
      })
    })

    dlTxtBtn?.addEventListener('click', async () => {
      if (!this.currentModalSong) return
      const filename = `${this.currentModalSong.title} - ${this.currentModalSong.artist}`
      const content = this.currentModalPlain || this.currentModalLrc
      if (!content) return
      await browser.runtime.sendMessage({
        action: 'download_lyric',
        data: { content, filename, format: 'txt' },
      })
    })
  }

  async openLyricModal(idx) {
    const song = this.songs[idx]
    if (!song) return

    this.currentModalSong = song
    this.currentModalLrc = ''
    this.currentModalPlain = ''
    this.activeModalTab = 'lrc'

    const modal = this.lyricModal
    if (!modal) return

    const titleEl = document.getElementById('modal-lyric-title')
    const artistEl = document.getElementById('modal-lyric-artist')
    const bodyEl = document.getElementById('modal-lyric-body')
    const footerEl = document.getElementById('modal-lyric-footer')
    const tabLrc = document.getElementById('modal-tab-lrc')
    const tabPlain = document.getElementById('modal-tab-plain')

    if (titleEl) titleEl.textContent = song.title || 'Lời bài hát'
    if (artistEl) artistEl.textContent = song.artist || 'NhacCuaTui'

    tabLrc?.classList.add('active')
    tabPlain?.classList.remove('active')

    bodyEl.innerHTML = `
      <div class="nct-lyric-loading">
        <span>${i18n('lyricLoading')}</span>
      </div>
    `
    footerEl.style.display = 'none'
    modal.style.display = 'flex'

    try {
      const songKey = song.key || song.songKey
      const res = await browser.runtime.sendMessage({
        action: 'get_lyric',
        songKey,
      })

      if (res && res.success && res.data) {
        this.currentModalLrc = (res.data.lrc || '').trim()
        this.currentModalPlain = (res.data.plain || '').trim()

        if (!this.currentModalLrc && !this.currentModalPlain) {
          bodyEl.innerHTML = `<div class="nct-lyric-empty">${i18n('lyricEmpty')}</div>`
          return
        }

        footerEl.style.display = 'flex'
        this.renderModalContent()
      } else {
        bodyEl.innerHTML = `<div class="nct-lyric-empty">${res?.error || i18n('lyricEmpty')}</div>`
      }
    } catch (err) {
      bodyEl.innerHTML = `<div class="nct-lyric-empty">${err.message || i18n('lyricEmpty')}</div>`
    }
  }

  renderModalContent() {
    const bodyEl = document.getElementById('modal-lyric-body')
    if (!bodyEl) return

    if (this.activeModalTab === 'lrc') {
      if (!this.currentModalLrc) {
        bodyEl.innerHTML = `<div class="nct-lyric-empty">${i18n('lyricEmpty')}</div>`
        return
      }

      const lines = this.currentModalLrc.split(/\r?\n/).filter(Boolean)
      const hasTime = lines.some((l) => /\[\d{2}:\d{2}/.test(l))

      if (hasTime) {
        const rows = lines.map((line) => {
          const timeMatch = line.match(/^\[(\d{2}:\d{2}(?:\.\d{2,3})?)\](.*)$/)
          if (timeMatch) {
            const text = timeMatch[2].trim()
            if (!text) return ''
            return `
              <div class="nct-lrc-row">
                <span class="nct-lrc-time">${timeMatch[1]}</span>
                <span class="nct-lrc-text">${this.escapeHtml(text)}</span>
              </div>
            `
          }
          if (!line.startsWith('[')) {
            return `<div class="nct-lrc-row"><span class="nct-lrc-text">${this.escapeHtml(line)}</span></div>`
          }
          return ''
        }).filter(Boolean).join('')

        bodyEl.innerHTML = rows || `<div class="nct-lyric-empty">${i18n('lyricEmpty')}</div>`
      } else {
        bodyEl.innerHTML = `<div class="nct-plain-text">${this.escapeHtml(this.currentModalLrc)}</div>`
      }
    } else {
      const text = this.currentModalPlain || this.currentModalLrc
      if (!text) {
        bodyEl.innerHTML = `<div class="nct-lyric-empty">${i18n('lyricEmpty')}</div>`
      } else {
        bodyEl.innerHTML = `<div class="nct-plain-text">${this.escapeHtml(text)}</div>`
      }
    }
  }

  async downloadAllLyrics() {
    const checkedRows = this.tableBody.querySelectorAll('.song-check:checked')
    if (checkedRows.length === 0) return

    this.btnDownloadAllLyrics.disabled = true
    const origHTML = this.btnDownloadAllLyrics.innerHTML
    this.btnDownloadAllLyrics.textContent = i18n('popupStatusProcessing')

    for (const cb of checkedRows) {
      const idx = parseInt(cb.getAttribute('data-idx'), 10)
      const song = this.songs[idx]
      if (!song) continue

      const statusEl = document.getElementById(`status-${idx}`)
      const filename = `${song.title} - ${song.artist}`
      if (statusEl) {
        statusEl.className = 'status-badge downloading'
        statusEl.textContent = i18n('popupStatusProcessing')
      }

      try {
        const songKey = song.key || song.songKey
        const res = await browser.runtime.sendMessage({
          action: 'get_lyric',
          songKey,
        })

        if (res && res.success && res.data) {
          const content = res.data.lrc || res.data.plain
          if (content) {
            await browser.runtime.sendMessage({
              action: 'download_lyric',
              data: {
                content,
                filename,
                format: 'lrc',
              },
            })
            if (statusEl) {
              statusEl.className = 'status-badge completed'
              statusEl.textContent = 'Lyric OK'
            }
          } else {
            if (statusEl) {
              statusEl.className = 'status-badge error'
              statusEl.textContent = i18n('lyricEmpty')
            }
          }
        } else {
          if (statusEl) {
            statusEl.className = 'status-badge error'
            statusEl.textContent = res?.error || i18n('lyricEmpty')
          }
        }
      } catch (e) {
        if (statusEl) {
          statusEl.className = 'status-badge error'
          statusEl.textContent = e.message
        }
      }

      await new Promise((r) => setTimeout(r, 400))
    }

    this.btnDownloadAllLyrics.disabled = false
    this.btnDownloadAllLyrics.innerHTML = origHTML
  }

  escapeHtml(str) {
    if (!str) return ''
    return str
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#039;')
  }
}

document.addEventListener('DOMContentLoaded', () => {
  new NctDownloadPopupManager()
})
