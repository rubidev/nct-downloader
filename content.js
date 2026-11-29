// Cross-browser compatibility
if (typeof browser === 'undefined') {
  var browser = chrome
}

// i18n helper — tự động fallback về chuỗi gốc nếu key không tồn tại
const i18n = (key, ...subs) => {
  try {
    const msg = browser.i18n.getMessage(key, subs.length ? subs : undefined)
    return msg || key
  } catch (e) {
    return key
  }
}

class NctDownloader {
  constructor() {
    this.HOST = 'https://www.nhaccuatui.com'
    this.activeDropdownBtn = null

    this.setupMessageHandler()
    this.init()
  }

  async init() {
    this.injectScript()
    this.setupObserver()
    this.setupGlobalClickListeners()
    await this.waitForPageReady()
    this.addDownloadButtons()
  }

  waitForPageReady() {
    return new Promise((resolve) => {
      // Đã load xong hoàn toàn
      if (document.readyState === 'complete') return resolve()

      // Chờ window load rồi thêm nút
      window.addEventListener('load', resolve, { once: true })
    })
  }

  injectScript() {
    const script = document.createElement('script')
    script.src = browser.runtime.getURL('injected.js')
    script.onload = function () { this.remove() }
    ;(document.head || document.documentElement).appendChild(script)
  }

  setupMessageHandler() {
    browser.runtime.onMessage.addListener((message, sender, sendResponse) => {
      if (message.action === 'download_complete') {
        this.showToast(`${i18n('toastDownloadDone', message.filename)}`, 'success')
      } else if (message.action === 'download_error') {
        this.showToast(`${i18n('toastDownloadError', message.filename)} (${message.error})`, 'error')
      } else if (message.action === 'get_current_song') {
        this.getCurrentSongFromPage()
          .then((res) => sendResponse(res))
          .catch((err) => sendResponse({ success: false, error: err.message }))
        return true
      } else if (message.action === 'get_lyric') {
        this.fetchLyric(message.songKey)
          .then((res) => sendResponse(res))
          .catch((err) => sendResponse({ success: false, error: err.message }))
        return true
      } else if (message.action === 'get_song_meta') {
        const requestId = crypto.randomUUID()
        window.postMessage({ type: 'GET_NCT_SONG_META', songKey: message.songKey, requestId }, '*')
        this.waitForMessage('NCT_SONG_META_RESPONSE', 15000, requestId)
          .then((res) => sendResponse(res))
          .catch((err) => sendResponse({ success: false, error: err.message }))
        return true
      }
      return true
    })
  }

  setupObserver() {
    let debounceTimer = null
    const observer = new MutationObserver(() => {
      clearTimeout(debounceTimer)
      debounceTimer = setTimeout(() => this.addDownloadButtons(), 1000)
    })
    observer.observe(document.body, { childList: true, subtree: true })
  }

  addDownloadButtons() {
    this.addPlayerDownloadButton()
    this.addSongListDownloadButtons()
    this.addPlaylistDownloadButton()
    this.replaceMainDownloadButton()
  }

  // --- Helper lấy text từ element ---
  getElText(el) {
    if (!el) return ''
    return (el.getAttribute('title') || el.textContent || '').replace(/[\s\u00a0]+/g, ' ').trim()
  }

  // --- Helper lấy metadata bài hát từ một container DOM ---
  getSongMeta(container) {
    const titleEl =
      container.querySelector('.song-name > .name') ||
      container.querySelector('.title-container .name') ||
      container.querySelector('.name') ||
      container.querySelector('.tit') ||
      container.querySelector('.song-name')

    const artistEl =
      container.querySelector('.artist-wrap .name-text') ||
      container.querySelector('.artist-wrap') ||
      container.querySelector('.artist') ||
      container.querySelector('.singer')

    return {
      title: this.getElText(titleEl) || 'NhacCuaTui',
      artist: this.getElText(artistEl) || 'Various Artists',
    }
  }

  // --- Helper lấy songKey từ một item DOM ---
  findSongKey(item) {
    let key =
      item.getAttribute('data-key') ||
      item.getAttribute('data-song-key') ||
      item.getAttribute('data-id')

    if (!key) {
      const link = item.querySelector('a[href*="/song/"], a[href*="/bai-hat/"]')
      if (link) {
        const m = link.href.match(/\/song\/([a-zA-Z0-9_-]+)/) || link.href.match(/bai-hat\/.*\.([a-zA-Z0-9_-]+)\.html/)
        if (m) key = m[1]
      }
    }
    return key || null
  }

  // 1. Nút download trên thanh Player
  addPlayerDownloadButton() {
    const playerWrap = document.querySelector('.music-player-wrap')
    if (!playerWrap || playerWrap.querySelector('.nct-player-download-btn')) return

    const targetContainer =
      playerWrap.querySelector('.action-wrap') ||
      playerWrap.querySelector('.right-wrap') ||
      playerWrap.querySelector('.music-info')

    if (targetContainer) {
      const btn = this.createDownloadButton(i18n('btnDownloadPlaying'))
      btn.classList.add('nct-player-download-btn')
      btn.addEventListener('click', (e) => {
        e.stopPropagation()
        const { title, artist } = this.getSongMeta(playerWrap)
        this.openQualityDropdown(btn, null, title, artist)
      })
      targetContainer.appendChild(btn)
    }
  }

  // 2. Nút download cho từng bài trong danh sách
  addSongListDownloadButtons() {
    // Không lọc theo class has-nct-download: Vue của NCT có thể vẽ lại dòng và xoá mất nút đã chèn
    // trong khi class vẫn còn → kiểm tra nút còn thật trong DOM rồi chèn lại nếu mất
    document.querySelectorAll('.song-item, .ranking-item').forEach((item) => {
      const actionContainer =
        item.querySelector('.expand-box') ||
        item.querySelector('.uploader-box') ||
        item.querySelector('.info-wrap')

      if (actionContainer && !item.querySelector('.nct-download-btn')) {
        const btn = this.createDownloadButton(i18n('btnDownloadSong'))
        btn.addEventListener('click', (e) => {
          e.stopPropagation()
          this.openQualityDropdownForListItem(item, btn)
        })

        if (actionContainer.classList.contains('expand-box')) {
          actionContainer.after(btn)
        } else {
          actionContainer.appendChild(btn)
        }
        item.classList.add('has-nct-download')
      }
    })
  }

  // 3. Nút tải Playlist / Album
  addPlaylistDownloadButton() {
    const isPlaylistPage =
      window.location.href.includes('/playlist/') ||
      window.location.href.includes('/album/') ||
      window.location.href.includes('/bang-xep-hang/')

    if (!isPlaylistPage) return

    const headerActions =
      document.querySelector('.playlist-info .actions') ||
      document.querySelector('.tit-wrap') ||
      document.querySelector('.main-wrap .actions-wrap')

    if (headerActions && !headerActions.querySelector('.nct-album-download-btn')) {
      const btn = document.createElement('button')
      btn.className = 'nct-album-download-btn'
      btn.innerHTML = `<svg viewBox="0 0 24 24"><path d="M5 20h14v-2H5v2zM19 9h-4V3H9v6H5l7 7 7-7z"/></svg><span>${i18n('btnDownloadPlaylist')}</span>`
      btn.addEventListener('click', () => this.downloadPlaylist())
      headerActions.appendChild(btn)
    }
  }

  // 4. Thay thế nút Download mặc định (.el-dropdown chứa .play-btn)
  replaceMainDownloadButton() {
    document.querySelectorAll('.el-dropdown:not(.nct-replaced)').forEach((dropdown) => {
      if (!dropdown.querySelector('.play-btn')) return

      const hasDownloadIcon = dropdown.querySelector('use[*|href*="download"], use[*|href*="Download"]')
      const hasDownloadText = /download|tải/i.test(dropdown.textContent)
      if (!hasDownloadIcon && !hasDownloadText) return

      dropdown.classList.add('nct-replaced')
      const newDropdown = dropdown.cloneNode(true)
      newDropdown.classList.add('nct-main-download-btn')
      dropdown.replaceWith(newDropdown)

      newDropdown.addEventListener('click', (e) => {
        e.preventDefault()
        e.stopPropagation()
        e.stopImmediatePropagation()
        this.handleMainDownloadButtonClick(newDropdown)
      }, true)
    })
  }

  createDownloadButton(title = i18n('btnDownloadSong')) {
    const button = document.createElement('button')
    button.className = 'nct-download-btn'
    button.title = title
    button.innerHTML = `<svg viewBox="0 0 24 24"><path d="M5 20h14v-2H5v2zM19 9h-4V3H9v6H5l7 7 7-7z"/></svg>`
    return button
  }

  getPageMetaInfo() {
    const meta = document.querySelector('meta[property="al:android:url"]')
    if (meta?.content) {
      const c = meta.content
      const typeMatch = c.match(/type=([^&]+)/)
      const valueMatch = c.match(/value=([^&]+)/)
      return {
        type: typeMatch ? typeMatch[1].toLowerCase() : null,
        value: valueMatch ? valueMatch[1] : null,
      }
    }

    // Fallback qua URL
    const path = window.location.pathname
    if (path.includes('/song/') || path.includes('/bai-hat/')) {
      const m = path.match(/\.([a-zA-Z0-9_-]+)\.html/) || path.match(/\/song\/([a-zA-Z0-9_-]+)/)
      return { type: 'song', value: m?.[1] || null }
    }
    if (path.includes('/playlist/') || path.includes('/album/')) {
      const m = path.match(/\/playlist\/([a-zA-Z0-9_-]+)/) || path.match(/\.([a-zA-Z0-9_-]+)\.html/)
      return { type: 'playlist', value: m?.[1] || null }
    }

    return { type: null, value: null }
  }

  handleMainDownloadButtonClick(btn) {
    const { type, value } = this.getPageMetaInfo()

    if (type === 'playlist') {
      this.downloadPlaylist(value)
      return
    }

    // Song hoặc fallback
    const titleEl =
      document.querySelector('.title-container .name') ||
      document.querySelector('.song-name > .name') ||
      document.querySelector('h1')
    const artistEl =
      document.querySelector('.artist-wrap .name-text') ||
      document.querySelector('.artist-wrap') ||
      document.querySelector('.singer')

    let title = this.getElText(titleEl) || document.title.replace(' - NhacCuaTui', '').trim()
    let artist = this.getElText(artistEl) || 'Various Artists'

    if (window.location.pathname.includes('/playlist/') || window.location.pathname.includes('/album/')) {
      this.downloadPlaylist(value)
    } else {
      this.openQualityDropdown(btn, value, title, artist)
    }
  }

  openQualityDropdownForListItem(item, btn) {
    const { title, artist } = this.getSongMeta(item)
    const songKey = this.findSongKey(item)

    const idxEl = item.querySelector('.check-idx-box-wrap .idx') || item.querySelector('.idx')
    let itemIndex = -1
    if (idxEl) {
      const parsed = parseInt(idxEl.textContent.trim(), 10)
      if (!isNaN(parsed) && parsed > 0) itemIndex = parsed - 1
    }

    this.openQualityDropdown(btn, songKey, title, artist, itemIndex)
  }

  closeQualityDropdown() {
    document.getElementById('nct-active-dropdown')?.remove()
    if (this.activeDropdownBtn) {
      this.activeDropdownBtn.classList.remove('active-dropdown')
      this.activeDropdownBtn = null
    }
  }

  async openQualityDropdown(btn, songKey, songTitle = null, songArtist = null, itemIndex = -1) {
    if (this.activeDropdownBtn === btn) {
      this.closeQualityDropdown()
      return
    }

    this.closeQualityDropdown()
    this.activeDropdownBtn = btn
    btn.classList.add('active-dropdown')

    const dropdown = document.createElement('div')
    dropdown.className = 'nct-quality-dropdown'
    dropdown.id = 'nct-active-dropdown'
    dropdown.innerHTML = `
      <div class="nct-qd-header">
        <span class="nct-qd-title">${this.escapeHtml(songTitle || i18n('dropdownLoading'))}</span>
        <span class="nct-qd-artist">${this.escapeHtml(songArtist || 'NhacCuaTui')}</span>
      </div>
      <div class="nct-qd-loading">
        <div class="nct-qd-spinner"></div>
        <span>${i18n('dropdownLoading')}</span>
      </div>
    `

    document.body.appendChild(dropdown)
    this.positionDropdown(dropdown, btn)

    try {
      const requestId = crypto.randomUUID()
      window.postMessage({ type: 'GET_NCT_SONG_QUALITIES', songKey, songTitle, songArtist, itemIndex, requestId }, '*')

      const res = await this.waitForMessage('NCT_SONG_QUALITIES_RESPONSE', 15000, requestId)
      if (!document.getElementById('nct-active-dropdown')) return

      dropdown.querySelector('.nct-qd-loading')?.remove()

      if (res?.success && res.data) {
        const { title, artist, qualities = [], songKey: resolvedKey } = res.data
        dropdown.querySelector('.nct-qd-title').textContent = title || songTitle
        dropdown.querySelector('.nct-qd-artist').textContent = artist || songArtist

        if (qualities.length > 0) {
          const listEl = document.createElement('div')
          listEl.className = 'nct-qd-list'
          qualities.forEach((q) => {
            const itemBtn = this.createQualityItem(q, () => {
              this.closeQualityDropdown()
              this.triggerDownload(q.url, `${title} - ${artist}`, q.quality, resolvedKey || songKey)
            })
            listEl.appendChild(itemBtn)
          })
          dropdown.appendChild(listEl)
        } else {
          const emptyEl = document.createElement('div')
          emptyEl.className = 'nct-qd-empty'
          emptyEl.textContent = i18n('dropdownEmpty')
          dropdown.appendChild(emptyEl)
        }

        // Thêm mục Lyric vào dropdown nếu có songKey
        const effectiveKey = resolvedKey || songKey
        if (effectiveKey) {
          const lyricDivider = document.createElement('div')
          lyricDivider.className = 'nct-qd-section-divider'
          dropdown.appendChild(lyricDivider)

          const lyricHeader = document.createElement('div')
          lyricHeader.className = 'nct-qd-section-title'
          lyricHeader.innerHTML = `<span>${i18n('lyricSectionTitle')}</span>`
          dropdown.appendChild(lyricHeader)

          const lyricGrid = document.createElement('div')
          lyricGrid.className = 'nct-qd-lyric-grid'

          // 1. Xem lời bài hát
          const btnViewLyric = document.createElement('button')
          btnViewLyric.type = 'button'
          btnViewLyric.className = 'nct-qd-lyric-btn'
          btnViewLyric.innerHTML = `
            <span class="nct-qd-badge q-lyric">Lyric</span>
            <span class="nct-qd-lyric-label">${i18n('actionViewLyric')}</span>
          `
          btnViewLyric.addEventListener('click', (e) => {
            e.stopPropagation()
            this.closeQualityDropdown()
            this.showLyricModal(effectiveKey, title || songTitle, artist || songArtist)
          })

          // 2. Tải .LRC
          const btnDlLrc = document.createElement('button')
          btnDlLrc.type = 'button'
          btnDlLrc.className = 'nct-qd-lyric-btn'
          btnDlLrc.innerHTML = `
            <span class="nct-qd-badge q-lrc">.LRC</span>
            <span class="nct-qd-lyric-label">${i18n('actionDownloadLrc')}</span>
          `
          btnDlLrc.addEventListener('click', (e) => {
            e.stopPropagation()
            this.closeQualityDropdown()
            this.downloadLyricDirect(effectiveKey, `${title || songTitle} - ${artist || songArtist}`, 'lrc')
          })

          // 3. Tải .TXT
          const btnDlTxt = document.createElement('button')
          btnDlTxt.type = 'button'
          btnDlTxt.className = 'nct-qd-lyric-btn'
          btnDlTxt.innerHTML = `
            <span class="nct-qd-badge q-txt">.TXT</span>
            <span class="nct-qd-lyric-label">${i18n('actionDownloadTxt')}</span>
          `
          btnDlTxt.addEventListener('click', (e) => {
            e.stopPropagation()
            this.closeQualityDropdown()
            this.downloadLyricDirect(effectiveKey, `${title || songTitle} - ${artist || songArtist}`, 'txt')
          })

          lyricGrid.appendChild(btnViewLyric)
          lyricGrid.appendChild(btnDlLrc)
          lyricGrid.appendChild(btnDlTxt)
          dropdown.appendChild(lyricGrid)
        }
      } else {
        dropdown.insertAdjacentHTML('beforeend', `<span class="nct-qd-error">${res?.error || i18n('dropdownEmpty')}</span>`)
      }

      this.positionDropdown(dropdown, btn)
    } catch (err) {
      dropdown.querySelector('.nct-qd-loading')?.remove()
      dropdown.insertAdjacentHTML('beforeend', `<span class="nct-qd-error">${err.message || i18n('dropdownEmpty')}</span>`)
    }
  }

  createQualityItem(q, onClick) {
    const wrap = document.createElement('div')
    wrap.className = 'nct-qd-item-wrap'

    const btn = document.createElement('button')
    btn.type = 'button'
    btn.className = 'nct-qd-item'
    btn.innerHTML = `
      <div class="nct-qd-item-left">
        <div class="nct-qd-labels">
          <span class="nct-qd-qname">${q.name}</span>
          <span class="nct-qd-badge q-${q.quality}">${q.badge}</span>
        </div>
      </div>
      <div class="nct-qd-item-right">
        ${q.fileSize ? `<span class="nct-qd-size">${this.formatBytes(q.fileSize)}</span>` : ''}
        <svg class="nct-qd-dl-icon" viewBox="0 0 24 24"><path d="M5 20h14v-2H5v2zM19 9h-4V3H9v6H5l7 7 7-7z"/></svg>
      </div>
    `
    btn.addEventListener('click', (e) => { e.stopPropagation(); onClick() })

    const copyBtn = document.createElement('button')
    copyBtn.type = 'button'
    copyBtn.className = 'nct-qd-copy-btn'
    copyBtn.title = 'Copy link'
    copyBtn.innerHTML = `<svg viewBox="0 0 24 24"><path d="M3.9 12c0-1.71 1.39-3.1 3.1-3.1h4V7H7c-2.76 0-5 2.24-5 5s2.24 5 5 5h4v-1.9H7c-1.71 0-3.1-1.39-3.1-3.1zM8 13h8v-2H8v2zm9-6h-4v1.9h4c1.71 0 3.1 1.39 3.1 3.1s-1.39 3.1-3.1 3.1h-4V17h4c2.76 0 5-2.24 5-5s-2.24-5-5-5z"/></svg>`
    copyBtn.addEventListener('click', (e) => { e.stopPropagation(); this.copyLink(q.url, copyBtn) })

    wrap.appendChild(btn)
    wrap.appendChild(copyBtn)
    return wrap
  }

  async copyLink(url, btn) {
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(url)
      } else {
        const ta = document.createElement('textarea')
        ta.value = url
        document.body.appendChild(ta)
        ta.select()
        document.execCommand('copy')
        ta.remove()
      }
      const origHTML = btn.innerHTML
      btn.innerHTML = `<svg viewBox="0 0 24 24"><path d="M9 16.17L4.83 12l-1.42 1.41L9 19 21 7l-1.41-1.41z"/></svg>`
      btn.classList.add('copied')
      btn.title = i18n('btnCopyLinkDone')
      setTimeout(() => {
        btn.innerHTML = origHTML
        btn.classList.remove('copied')
        btn.title = i18n('btnCopyLink')
      }, 1800)
    } catch (err) {
      console.error('Không thể sao chép link:', err)
    }
  }

  positionDropdown(dropdown, btn) {
    const rect = btn.getBoundingClientRect()
    const ddWidth = 280
    const ddHeight = dropdown.offsetHeight || 160

    let left = rect.left + rect.width / 2 - ddWidth / 2
    left = Math.max(12, Math.min(left, window.innerWidth - ddWidth - 12))

    let top = rect.bottom + ddHeight > window.innerHeight - 20
      ? rect.top - ddHeight - 8
      : rect.bottom + 8
    // Không để menu tràn khỏi mép trên / dưới màn hình (menu cao hơn màn hình thì tự cuộn)
    top = Math.max(12, Math.min(top, window.innerHeight - ddHeight - 12))

    dropdown.style.left = `${Math.round(left)}px`
    dropdown.style.top = `${Math.round(top)}px`
  }

  async triggerDownload(url, filename, quality, songKey = null) {
    this.showToast(i18n('toastDownloading', filename, quality), 'info')

    try {
      const dlResult = await browser.runtime.sendMessage({ action: 'download_song', data: { url, filename, quality, songKey } })
      if (!dlResult?.success) this.showToast(dlResult?.error || i18n('toastDownloadError', filename), 'error')
    } catch (e) {
      this.showToast(e.message || i18n('toastDownloadError', filename), 'error')
    }
  }

  async downloadPlaylist(playlistKey = null) {
    this.showToast(i18n('toastFetchingPlaylist'), 'info')

    try {
      if (!playlistKey) {
        const metaInfo = this.getPageMetaInfo()
        if (metaInfo.type === 'playlist') playlistKey = metaInfo.value
      }

      const requestId = crypto.randomUUID()
      window.postMessage({ type: 'GET_NCT_QUEUE', playlistKey, requestId }, '*')

      const res = await this.waitForMessage('NCT_QUEUE_RESPONSE', 15000, requestId)
      let songs = res?.data || []

      // Fallback: bóc từ DOM nếu queue trống
      if (songs.length === 0) {
        document.querySelectorAll('.song-item').forEach((el, idx) => {
          const { title, artist } = this.getSongMeta(el)
          if (title && title !== 'NhacCuaTui') {
            songs.push({ key: `dom_${idx}`, title, artist, qualityUrls: {} })
          }
        })
      }

      if (songs.length === 0) {
        this.showToast(i18n('toastNoSongs'), 'error')
        return
      }

      const albumTitle =
        res?.name ||
        document.querySelector('h1')?.textContent.trim() ||
        document.title.replace(' - NhacCuaTui', '').trim() ||
        'NhacCuaTui Playlist'

      await browser.runtime.sendMessage({
        action: 'open_popup',
        data: { songs, title: albumTitle, albumName: albumTitle, type: 'playlist' },
      })
    } catch (e) {
      console.error('Lỗi khi mở download playlist:', e)
      this.showToast(i18n('toastCannotOpenManager'), 'error')
    }
  }

  async getCurrentSongFromPage() {
    const requestId = crypto.randomUUID()
    window.postMessage({ type: 'GET_NCT_CURRENT_SONG', requestId }, '*')
    return this.waitForMessage('NCT_CURRENT_SONG_RESPONSE', 10000, requestId)
  }

  waitForMessage(expectedType, timeoutMs = 20000, requestId = null) {
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        window.removeEventListener('message', handler)
        reject(new Error(i18n('errorTimeout')))
      }, timeoutMs)

      function handler(event) {
        if (!event.data || typeof event.data !== 'object') return
        if (event.data.type !== expectedType) return
        if (requestId && event.data.requestId && event.data.requestId !== requestId) return
        clearTimeout(timer)
        window.removeEventListener('message', handler)
        resolve(event.data)
      }

      window.addEventListener('message', handler)
    })
  }

  setupGlobalClickListeners() {
    document.addEventListener('click', (e) => {
      const dropdown = document.getElementById('nct-active-dropdown')
      if (dropdown && !dropdown.contains(e.target) && !e.target.closest('.nct-download-btn, .nct-main-download-btn')) {
        this.closeQualityDropdown()
      }
    })

    window.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') this.closeQualityDropdown()
    })

    window.addEventListener('scroll', () => {
      const dd = document.getElementById('nct-active-dropdown')
      if (this.activeDropdownBtn && dd) this.positionDropdown(dd, this.activeDropdownBtn)
    }, true)
  }

  showToast(message, type = 'info') {
    let container = document.querySelector('.nct-toast-container')
    if (!container) {
      container = document.createElement('div')
      container.className = 'nct-toast-container'
      document.body.appendChild(container)
    }

    const icons = {
      success: '<svg viewBox="0 0 24 24"><path d="M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2zm-2 15l-5-5 1.41-1.41L10 14.17l7.59-7.59L19 8l-9 9z"/></svg>',
      error: '<svg viewBox="0 0 24 24"><path d="M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2zm1 15h-2v-2h2v2zm0-4h-2V7h2v6z"/></svg>',
      info: '<svg viewBox="0 0 24 24"><path d="M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2zm1 15h-2v-6h2v6zm0-8h-2V7h2v2z"/></svg>',
    }
    const toast = document.createElement('div')
    toast.className = `nct-toast ${type}`
    toast.innerHTML = `${icons[type] || icons.info}<span>${message}</span>`
    container.appendChild(toast)

    requestAnimationFrame(() => toast.classList.add('show'))
    setTimeout(() => {
      toast.classList.remove('show')
      toast.classList.add('hide')
      setTimeout(() => toast.remove(), 400)
    }, 4000)
  }

  async fetchLyric(songKey) {
    const requestId = crypto.randomUUID()
    window.postMessage({ type: 'GET_NCT_LYRIC', songKey, requestId }, '*')
    return this.waitForMessage('NCT_LYRIC_RESPONSE', 15000, requestId)
  }

  async downloadLyricDirect(songKey, filename, format = 'lrc') {
    this.showToast(i18n('toastLyricDownloading', filename), 'info')
    try {
      const res = await this.fetchLyric(songKey)
      if (!res?.success || !res.data) {
        throw new Error(res?.error || i18n('lyricEmpty'))
      }
      const content = format === 'txt'
        ? (res.data.plain || res.data.lrc)
        : (res.data.lrc || res.data.plain)

      if (!content || !content.trim()) {
        throw new Error(i18n('lyricEmpty'))
      }

      const dlRes = await browser.runtime.sendMessage({
        action: 'download_lyric',
        data: {
          content,
          filename,
          format,
        },
      })

      if (dlRes?.success) {
        this.showToast(i18n('toastLyricDone', filename), 'success')
      } else {
        throw new Error(dlRes?.error || 'Lỗi khi tải file lời')
      }
    } catch (err) {
      this.showToast(`${i18n('toastLyricError', filename)} (${err.message})`, 'error')
    }
  }

  showLyricModal(songKey, title = 'Lời bài hát', artist = 'NhacCuaTui') {
    document.getElementById('nct-lyric-modal')?.remove()

    const modal = document.createElement('div')
    modal.className = 'nct-lyric-overlay'
    modal.id = 'nct-lyric-modal'

    modal.innerHTML = `
      <div class="nct-lyric-box" role="dialog" aria-modal="true">
        <div class="nct-lyric-header">
          <div class="nct-lyric-title-wrap">
            <h3 class="nct-lyric-title">${this.escapeHtml(title)}</h3>
            <p class="nct-lyric-artist">${this.escapeHtml(artist)}</p>
          </div>
          <button type="button" class="nct-lyric-close" title="${i18n('modalClose')}"><svg viewBox="0 0 24 24"><path d="M19 6.41L17.59 5 12 10.59 6.41 5 5 6.41 10.59 12 5 17.59 6.41 19 12 13.41 17.59 19 19 17.59 13.41 12z"/></svg></button>
        </div>
        <div class="nct-lyric-tabs">
          <button type="button" class="nct-lyric-tab-btn active" data-tab="lrc">${i18n('lyricTabLrc')}</button>
          <button type="button" class="nct-lyric-tab-btn" data-tab="plain">${i18n('lyricTabPlain')}</button>
        </div>
        <div class="nct-lyric-body">
          <div class="nct-lyric-loading">
            <div class="nct-qd-spinner"></div>
            <span>${i18n('lyricLoading')}</span>
          </div>
        </div>
        <div class="nct-lyric-footer" style="display: none;">
          <button type="button" class="nct-lyric-btn secondary btn-copy-lyric">${i18n('lyricCopy')}</button>
          <div class="nct-lyric-btn-group">
            <button type="button" class="nct-lyric-btn secondary btn-dl-lrc-modal">${i18n('actionDownloadLrc')}</button>
            <button type="button" class="nct-lyric-btn primary btn-dl-txt-modal">${i18n('actionDownloadTxt')}</button>
          </div>
        </div>
      </div>
    `

    document.body.appendChild(modal)

    const closeBtn = modal.querySelector('.nct-lyric-close')
    const bodyEl = modal.querySelector('.nct-lyric-body')
    const footerEl = modal.querySelector('.nct-lyric-footer')
    const tabBtns = modal.querySelectorAll('.nct-lyric-tab-btn')
    const copyBtn = modal.querySelector('.btn-copy-lyric')
    const dlLrcBtn = modal.querySelector('.btn-dl-lrc-modal')
    const dlTxtBtn = modal.querySelector('.btn-dl-txt-modal')

    let activeTab = 'lrc'
    let currentLrc = ''
    let currentPlain = ''

    const closeModal = () => {
      document.removeEventListener('keydown', onKeyDown)
      modal.remove()
    }

    const onKeyDown = (e) => {
      if (e.key === 'Escape') closeModal()
    }
    document.addEventListener('keydown', onKeyDown)

    closeBtn.addEventListener('click', closeModal)
    modal.addEventListener('click', (e) => {
      if (e.target === modal) closeModal()
    })

    const renderContent = () => {
      if (activeTab === 'lrc') {
        if (!currentLrc) {
          bodyEl.innerHTML = `<div class="nct-lyric-empty">${i18n('lyricEmpty')}</div>`
          return
        }

        const lines = currentLrc.split(/\r?\n/).filter(Boolean)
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
          bodyEl.innerHTML = `<div class="nct-plain-text">${this.escapeHtml(currentLrc)}</div>`
        }
      } else {
        const text = currentPlain || currentLrc
        if (!text) {
          bodyEl.innerHTML = `<div class="nct-lyric-empty">${i18n('lyricEmpty')}</div>`
        } else {
          bodyEl.innerHTML = `<div class="nct-plain-text">${this.escapeHtml(text)}</div>`
        }
      }
    }

    tabBtns.forEach((btn) => {
      btn.addEventListener('click', () => {
        tabBtns.forEach((b) => b.classList.remove('active'))
        btn.classList.add('active')
        activeTab = btn.dataset.tab
        renderContent()
      })
    })

    copyBtn.addEventListener('click', async () => {
      const text = activeTab === 'lrc' ? (currentLrc || currentPlain) : (currentPlain || currentLrc)
      if (!text) return
      await this.copyLink(text, copyBtn)
    })

    dlLrcBtn.addEventListener('click', () => {
      this.downloadLyricDirect(songKey, `${title} - ${artist}`, 'lrc')
    })

    dlTxtBtn.addEventListener('click', () => {
      this.downloadLyricDirect(songKey, `${title} - ${artist}`, 'txt')
    })

    // Fetch lyric data
    this.fetchLyric(songKey)
      .then((res) => {
        if (!modal.isConnected) return
        if (res?.success && res.data) {
          currentLrc = (res.data.lrc || '').trim()
          currentPlain = (res.data.plain || '').trim()

          if (!currentLrc && !currentPlain) {
            bodyEl.innerHTML = `<div class="nct-lyric-empty">${i18n('lyricEmpty')}</div>`
            return
          }

          footerEl.style.display = 'flex'
          renderContent()
        } else {
          bodyEl.innerHTML = `<div class="nct-lyric-empty">${res?.error || i18n('lyricEmpty')}</div>`
        }
      })
      .catch((err) => {
        if (!modal.isConnected) return
        bodyEl.innerHTML = `<div class="nct-lyric-empty">${err.message || i18n('lyricEmpty')}</div>`
      })
  }

  formatBytes(bytes) {
    if (!bytes || bytes <= 0) return ''
    const sizes = ['B', 'KB', 'MB', 'GB']
    const i = Math.floor(Math.log(bytes) / Math.log(1024))
    return `${(bytes / Math.pow(1024, i)).toFixed(1)} ${sizes[i]}`
  }

  escapeHtml(str) {
    if (!str) return ''
    return str.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#039;')
  }
}

new NctDownloader()
