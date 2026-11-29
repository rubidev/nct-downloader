// Injected script để truy cập các biến global và Pinia store của NhacCuaTui (Nuxt 3)
;(function () {
  'use strict'

  class NctPageAPI {
    constructor() {
      this.ready = this.waitForReady()
      this.setupMessageListener()
    }

    waitForReady() {
      return new Promise((resolve) => {
        let attempts = 0
        const check = () => {
          attempts++
          if (typeof window.useNuxtApp === 'function') {
            try {
              const app = window.useNuxtApp()
              // Chờ Nuxt hydration hoàn tất và payload có dữ liệu
              if (app && app.isHydrating === false) return resolve()
              if (app?.payload?.data) return resolve()
            } catch (e) {}
          }
          if (attempts > 50) return resolve() // timeout dự phòng sau ~5s
          setTimeout(check, 100)
        }
        // Nếu document chưa load xong, đợi DOMContentLoaded trước
        if (document.readyState === 'loading') {
          document.addEventListener('DOMContentLoaded', check, { once: true })
        } else {
          check()
        }
      })
    }

    // --- Helpers truy cập Nuxt/Pinia ---

    get nuxtApp() {
      try {
        if (typeof window.useNuxtApp === 'function') return window.useNuxtApp()
      } catch (e) {}
      return null
    }

    getNuxtPayloadData() {
      try {
        const app = this.nuxtApp
        if (app?.payload) return app.payload
      } catch (e) {}
      if (window.__NUXT__?.data) return window.__NUXT__.data
      if (window.__NUXT__?.payload) return window.__NUXT__.payload
      return null
    }

    getMusicPlayerStore() {
      return window.__NUXT__?.pinia?.musicPlayer || null
    }

    // --- Xử lý tin nhắn ---

    setupMessageListener() {
      window.addEventListener('message', async (event) => {
        if (!event.data || typeof event.data !== 'object') return
        const { type, requestId } = event.data

        const reply = (extra) =>
          window.postMessage({ ...extra, requestId }, '*')

        if (type === 'GET_NCT_CURRENT_SONG') {
          await this.ready
          try {
            const data = this.getCurrentSongInfo()
            reply({ type: 'NCT_CURRENT_SONG_RESPONSE', success: !!data, data })
          } catch (e) {
            reply({ type: 'NCT_CURRENT_SONG_RESPONSE', success: false, error: e.message })
          }
        } else if (type === 'GET_NCT_SONG_QUALITIES') {
          await this.ready
          try {
            const data = await this.getSongQualities(event.data.songKey, event.data.songTitle, event.data.songArtist, event.data.itemIndex)
            reply({ type: 'NCT_SONG_QUALITIES_RESPONSE', success: true, data, songKey: event.data.songKey })
          } catch (e) {
            reply({ type: 'NCT_SONG_QUALITIES_RESPONSE', success: false, error: e.message, songKey: event.data.songKey })
          }
        } else if (type === 'GET_NCT_DOWNLOAD_LINK') {
          await this.ready
          try {
            const res = await this.getDownloadLink(event.data.songKey, event.data.quality)
            reply({ type: 'NCT_DOWNLOAD_LINK_RESPONSE', success: true, ...res, songKey: event.data.songKey })
          } catch (e) {
            reply({ type: 'NCT_DOWNLOAD_LINK_RESPONSE', success: false, error: e.message || 'Không thể lấy link tải', songKey: event.data.songKey })
          }
        } else if (type === 'GET_NCT_QUEUE') {
          await this.ready
          try {
            this.lastPlaylistName = null
            const data = await this.getMusicQueue(event.data.playlistKey)
            // name: tên chính thức của playlist/album từ API (giao diện điện thoại không có <h1>)
            reply({ type: 'NCT_QUEUE_RESPONSE', success: true, data, name: this.lastPlaylistName })
          } catch (e) {
            reply({ type: 'NCT_QUEUE_RESPONSE', success: false, error: e.message })
          }
        } else if (type === 'GET_NCT_SONG_META') {
          await this.ready
          try {
            const data = await this.getSongMeta(event.data.songKey)
            reply({ type: 'NCT_SONG_META_RESPONSE', success: !!data, data, songKey: event.data.songKey })
          } catch (e) {
            reply({ type: 'NCT_SONG_META_RESPONSE', success: false, error: e.message, songKey: event.data.songKey })
          }
        } else if (type === 'GET_NCT_LYRIC') {
          await this.ready
          try {
            const lyricData = await this.getLyric(event.data.songKey)
            reply({
              type: 'NCT_LYRIC_RESPONSE',
              success: true,
              data: lyricData,
              songKey: event.data.songKey,
            })
          } catch (e) {
            reply({
              type: 'NCT_LYRIC_RESPONSE',
              success: false,
              error: e.message || 'Không thể lấy lời bài hát',
              songKey: event.data.songKey,
            })
          }
        }
      })
    }

    // --- Chuẩn hóa chuỗi để so sánh ---

    cleanStr(str) {
      if (!str || typeof str !== 'string') return ''
      return str.normalize('NFC').replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#039;/g, "'").replace(/[\s\u00a0]+/g, ' ').trim().toLowerCase()
    }

    // --- Tìm kiếm bài hát trong cây dữ liệu ---

    findSongInternal(node, cleanTarget, allowFuzzy = false) {
      if (!node || typeof node !== 'object' || !cleanTarget) return null

      const nodeName = this.cleanStr(node.name)
      const nodeTitle = this.cleanStr(node.title)
      const nodeKey = this.cleanStr(node.key || node.songKey)

      const isMatch =
        (nodeKey && nodeKey === cleanTarget) ||
        (nodeName && nodeName === cleanTarget) ||
        (nodeTitle && nodeTitle === cleanTarget) ||
        (allowFuzzy && cleanTarget.length >= 3 && (
          (nodeName && (nodeName.includes(cleanTarget) || cleanTarget.includes(nodeName))) ||
          (nodeTitle && (nodeTitle.includes(cleanTarget) || cleanTarget.includes(nodeTitle)))
        ))

      if (isMatch && (node.streamURL || node.key || node.songKey || node.qualityDownload || node.duration)) {
        return node
      }

      if (Array.isArray(node)) {
        for (const item of node) {
          const result = this.findSongInternal(item, cleanTarget, allowFuzzy)
          if (result) return result
        }
      } else {
        for (const value of Object.values(node)) {
          const result = this.findSongInternal(value, cleanTarget, allowFuzzy)
          if (result) return result
        }
      }

      return null
    }

    findSong(node, targetNameOrKey) {
      if (!targetNameOrKey) return null
      const clean = this.cleanStr(targetNameOrKey)
      if (!clean) return null
      return this.findSongInternal(node, clean, false) || this.findSongInternal(node, clean, true)
    }

    findAllSongs(node, results = [], seenKeys = new Set()) {
      if (node === null || typeof node !== 'object') return results

      const key = node.key || node.songKey
      const name = node.name || node.title
      if (key && name && (node.streamURL || node.duration || node.qualityDownload)) {
        if (!seenKeys.has(key)) {
          seenKeys.add(key)
          results.push(node)
        }
      }

      const children = Array.isArray(node) ? node : Object.values(node)
      for (const child of children) this.findAllSongs(child, results, seenKeys)

      return results
    }

    // --- Thông tin bài hát đang phát ---

    getCurrentSongInfo() {
      const store = this.getMusicPlayerStore()
      if (store?.currentMusicInfo?.name) {
        const info = store.currentMusicInfo
        return {
          key: info.key,
          songKey: info.songKey || info.key,
          title: info.name,
          artist: info.artistName || 'Various Artists',
          duration: info.duration,
          image: info.image,
          qualityUrls: this.parseStreamURLs(info.streamURL || store.streamURL),
          streamURL: info.streamURL,
        }
      }

      // Fallback: DOM audio element
      const audio = document.querySelector('audio.audio') || document.querySelector('audio')
      if (audio?.src?.startsWith('http')) {
        const playerWrap = document.querySelector('.music-player-wrap')
        return {
          title: playerWrap?.querySelector('.music-info .name')?.textContent.trim() || 'Unknown Song',
          artist: playerWrap?.querySelector('.music-info .artist')?.textContent.trim() || 'Unknown Artist',
          qualityUrls: { '128': audio.src },
        }
      }

      return null
    }

    // --- Parse streamURL thành object { quality: url } ---

    parseStreamURLs(streamURL) {
      const qualityUrls = {}
      if (!streamURL) return qualityUrls

      if (Array.isArray(streamURL)) {
        for (const item of streamURL) {
          const url = item.download || item.stream || item.streamUrl || item.url || item.link || item.streamURL
          if (!url) continue
          const q = String(item.quality || item.type || item.bitrate || item.typeUI || '').toLowerCase()
          const key = q.includes('lossless') || q.includes('flac') ? 'lossless'
            : q.includes('320') || q.includes('hq') || url.includes('_hq') ? '320'
            : '128'
          qualityUrls[key] = url
        }
      } else if (typeof streamURL === 'object') {
        for (const [k, v] of Object.entries(streamURL)) {
          if (typeof v === 'string' && v.startsWith('http')) qualityUrls[k] = v
        }
      } else if (typeof streamURL === 'string' && streamURL.startsWith('http')) {
        qualityUrls['128'] = streamURL
      }

      return qualityUrls
    }

    // --- Lấy chi tiết bài hát qua Nuxt API ---

    async fetchSongDetail(key) {
      const app = this.nuxtApp
      if (app?.api?.getSongDetail) {
        try {
          const res = await app.api.getSongDetail({ key })
          if (res?.data && (res.data.streamURL || res.data.qualityDownload)) return res.data
        } catch (e) {
          console.warn('api.getSongDetail error:', e)
        }
      }
      return null
    }

    // --- Metadata đầy đủ để ghi vào file nhạc (ID3 / Vorbis) ---

    async getSongMeta(songKey) {
      if (!songKey) return null
      let d = await this.fetchSongDetail(songKey)
      if (!d) {
        const payloadData = this.getNuxtPayloadData()
        if (payloadData) d = this.findSong(payloadData, songKey)
      }
      if (!d) return null

      const album = Array.isArray(d.album) ? d.album[0] : (d.album && typeof d.album === 'object' ? d.album : null)
      const key = d.key || d.songKey || songKey
      // CDN NCT trả ảnh theo hậu tố kích thước: ..._300.jpg, ..._1000.jpg (không hậu tố = 152px)
      const sized = (url, size) =>
        typeof url === 'string' && /^https?:/.test(url)
          ? url.replace(/(?:_\d+)?\.(jpe?g|png|webp)(\?.*)?$/i, `_${size}.$1`)
          : ''
      const baseImage = d.image || d.bgImage || album?.image || ''
      return {
        key,
        title: d.name || '',
        artist: d.artistName || (Array.isArray(d.artist) ? d.artist.map((a) => a.name).filter(Boolean).join(', ') : ''),
        album: album?.name || '',
        albumArtist: album?.singerName || '',
        releaseDate: d.dateRelease || album?.dateRelease || null,
        genre: d.genreName || '',
        publisher: d.publisher || d.provider?.name || '',
        coverUrl: sized(baseImage, 1000),
        coverUrlSmall: sized(baseImage, 600) || baseImage,
        link: `https://www.nhaccuatui.com/song/${key}`,
      }
    }

    // --- Lấy music queue ---

    async getMusicQueue(playlistKey = null) {
      let items = []

      // 1. API getPlaylistDetail nếu có key
      const app = this.nuxtApp
      if (playlistKey && app?.api?.getPlaylistDetail) {
        try {
          const res = await app.api.getPlaylistDetail({ key: playlistKey })
          if (Array.isArray(res?.data?.listSong) && res.data.listSong.length > 0) {
            items = res.data.listSong
            this.lastPlaylistName = res.data.name || null
          }
        } catch (e) {
          console.warn('api.getPlaylistDetail error:', e)
        }
      }

      // 2. Pinia store
      if (items.length === 0) {
        const store = this.getMusicPlayerStore()
        items = store?.musicQueueInfo?.items || store?.playlist || []
      }

      // 3. Nuxt payload
      if (items.length === 0) {
        const payloadData = this.getNuxtPayloadData()
        if (payloadData) items = this.findAllSongs(payloadData)
      }

      return items.map((item) => ({
        key: item.key,
        songKey: item.songKey || item.key,
        title: item.name,
        artist: item.artistName || 'Various Artists',
        duration: item.duration,
        image: item.image,
        qualityUrls: this.parseStreamURLs(item.streamURL),
      }))
    }

    // --- Lấy link tải (dùng cho popup) ---

    async getDownloadLink(songKey, desiredQuality = 'lossless') {
      let song = null
      let qualityUrls = {}
      let title = 'NhacCuaTui'
      let artist = 'Artist'

      // 1. Payload → 2. Pinia store
      const payloadData = this.getNuxtPayloadData()
      if (payloadData && songKey) song = this.findSong(payloadData, songKey)

      if (!song) {
        const store = this.getMusicPlayerStore()
        if (store) {
          song = (store.currentMusicInfo?.key === songKey || !songKey)
            ? store.currentMusicInfo
            : store.musicQueueInfo?.items?.find((i) => i.key === songKey || i.songKey === songKey)
        }
      }

      if (song) {
        title = song.name || title
        artist = song.artistName || artist
        qualityUrls = this.parseStreamURLs(song.streamURL)
      }

      // 3. Gọi API nếu chưa có stream
      if (Object.keys(qualityUrls).length === 0 && songKey) {
        const detail = await this.fetchSongDetail(songKey)
        if (detail) {
          title = detail.name || title
          artist = detail.artistName || artist
          qualityUrls = this.parseStreamURLs(detail.streamURL)
        }
      }

      // 4. Fallback audio element (CHỈ KHI key khớp hoặc không có key)
      if (Object.keys(qualityUrls).length === 0) {
        const audio = document.querySelector('audio.audio') || document.querySelector('audio')
        if (audio?.src?.startsWith('http')) {
          const store = this.getMusicPlayerStore()
          const currentKey = store?.currentMusicInfo?.key || store?.currentMusicInfo?.songKey
          if (!songKey || currentKey === songKey) {
            qualityUrls['128'] = audio.src
            const playerWrap = document.querySelector('.music-player-wrap')
            title = playerWrap?.querySelector('.music-info .name')?.textContent.trim() || title
            artist = playerWrap?.querySelector('.music-info .artist')?.textContent.trim() || artist
          }
        }
      }

      if (Object.keys(qualityUrls).length === 0) {
        throw new Error('Chưa tìm thấy link stream cho bài hát này. Hãy thử bấm Play để phát bài.')
      }

      const chosenUrl =
        qualityUrls[desiredQuality] ||
        (desiredQuality === 'lossless' ? qualityUrls['320'] : null) ||
        qualityUrls['128'] ||
        Object.values(qualityUrls)[0]

      const actualQuality = Object.keys(qualityUrls).find((k) => qualityUrls[k] === chosenUrl) || desiredQuality

      return { downloadUrl: chosenUrl, quality: actualQuality, qualityUrls, filename: `${title} - ${artist}` }
    }

    // --- Lấy danh sách chất lượng (hiện dropdown) ---

    async _findSongForQualities(songKey, songTitle, itemIndex, payloadData) {
      let song = null

      if (payloadData) {
        if (songKey) song = this.findSong(payloadData, songKey)
        if (!song && songTitle) song = this.findSong(payloadData, songTitle)
        if (!song && itemIndex >= 0) {
          const allSongs = this.findAllSongs(payloadData)
          const cand = allSongs[itemIndex]
          if (cand) {
            const cleanCand = this.cleanStr(cand.name)
            const cleanTitle = this.cleanStr(songTitle)
            if (!cleanTitle || cleanCand.includes(cleanTitle) || cleanTitle.includes(cleanCand)) {
              song = cand
            }
          }
        }
      }

      if (!song) {
        const store = this.getMusicPlayerStore()
        if (store) {
          const cur = store.currentMusicInfo
          if (cur) {
            const isPlayerBar = !songKey && !songTitle
            const isKeyMatch = songKey && (cur.key === songKey || cur.songKey === songKey)
            const isNameMatch = songTitle && this.cleanStr(cur.name) === this.cleanStr(songTitle)
            if (isPlayerBar || isKeyMatch || isNameMatch) song = cur
          }

          if (!song && store.musicQueueInfo?.items) {
            song = store.musicQueueInfo.items.find((item) => {
              const iKey = item.key || item.songKey
              return (songKey && iKey === songKey) || (songTitle && this.cleanStr(item.name) === this.cleanStr(songTitle))
            })
          }
        }
      }

      // Pinia song store
      if (!song) {
        const sd = window.__NUXT__?.pinia?.song?.songData
        if (sd && ((songKey && (sd.key === songKey || sd.songKey === songKey)) || (songTitle && this.cleanStr(sd.name) === this.cleanStr(songTitle)))) {
          song = sd
        }
      }

      return song
    }

    async getSongQualities(songKey, songTitle = null, songArtist = null, itemIndex = -1) {
      const payloadData = this.getNuxtPayloadData()
      let song = await this._findSongForQualities(songKey, songTitle, itemIndex, payloadData)

      // Nếu chưa có streamURL, gọi API
      const targetKey = song?.key || song?.songKey || songKey
      const parsedInitial = this.parseStreamURLs(song?.streamURL)
      const hasStreams = Object.keys(parsedInitial).length > 0

      if (!hasStreams && targetKey) {
        const detail = await this.fetchSongDetail(targetKey)
        if (detail) song = { ...(song || {}), ...detail }
        else {
          // Fallback: Pinia song store getDetail
          try {
            const songStore =
              this.nuxtApp?.$pinia?._s?.get('song') ||
              window.$pinia?._s?.get('song') ||
              window.__NUXT__?.pinia?.['song']
            if (typeof songStore?.getDetail === 'function') {
              const detailRes = await songStore.getDetail(targetKey)
              const resData = detailRes?.data || detailRes
              if (resData?.streamURL || resData?.qualityDownload) {
                song = { ...(song || {}), ...resData }
              }
            }
          } catch (e) {
            console.warn('getDetail fallback error:', e)
          }
        }
      }

      let title = song?.name || songTitle || 'NhacCuaTui'
      let artist = song?.artistName || songArtist || 'Various Artists'
      const qualities = []

      if (song) {
        title = song.name || title
        artist = song.artistName || artist

        const streamList = Array.isArray(song.streamURL) ? song.streamURL : []
        const qList = Array.isArray(song.qualityDownload) ? song.qualityDownload : []
        const parsedUrls = this.parseStreamURLs(song.streamURL)
        const qPriority = [
          { type: 'lossless', name: 'Lossless', icon: '💎', badge: 'FLAC' },
          { type: '320', name: '320 kbps (HQ)', icon: '⚡', badge: 'MP3' },
          { type: '128', name: '128 kbps', icon: '🎵', badge: 'MP3' },
        ]

        for (const item of qPriority) {
          const streamObj = streamList.find((s) =>
            String(s.type || s.quality || '').toLowerCase().includes(item.type) ||
            String(s.typeUI || '').toLowerCase().includes(item.type)
          )
          const qMeta = qList.find((q) => String(q.key || '').toLowerCase().includes(item.type))
          const url =
            streamObj?.download ||
            streamObj?.stream ||
            streamObj?.streamUrl ||
            streamObj?.url ||
            qMeta?.download ||
            qMeta?.stream ||
            parsedUrls[item.type]

          if (url && typeof url === 'string' && url.startsWith('http')) {
            qualities.push({
              quality: item.type,
              name: qMeta?.name ? qMeta.name : item.name,
              icon: item.icon,
              badge: item.badge,
              fileSize: qMeta?.fileSize || null,
              url,
              isVip: !!(streamObj?.onlyVIP || qMeta?.onlyVIP),
            })
          }
        }
      }

      // Fallback cuối: audio đang phát (CHỈ KHI khớp title hoặc không có key/title)
      if (qualities.length === 0) {
        const audio = document.querySelector('audio.audio') || document.querySelector('audio')
        if (audio?.src?.startsWith('http')) {
          const playerWrap = document.querySelector('.music-player-wrap')
          const playingTitle = playerWrap?.querySelector('.music-info .name, .name')?.textContent.trim() || ''
          const playingArtist = playerWrap?.querySelector('.music-info .artist, .artist')?.textContent.trim() || ''
          const isPlayerBarRequest = !songKey && !songTitle
          const isMatchTitle = songTitle && playingTitle && this.cleanStr(songTitle) === this.cleanStr(playingTitle)

          if (isPlayerBarRequest || isMatchTitle) {
            title = playingTitle || title
            artist = playingArtist || artist
            const isLossless = audio.src.includes('.flac')
            qualities.push({
              quality: isLossless ? 'lossless' : '128',
              name: isLossless ? 'Lossless (FLAC)' : '128 kbps (MP3)',
              icon: isLossless ? '💎' : '🎵',
              badge: isLossless ? 'FLAC' : 'MP3',
              fileSize: null,
              url: audio.src,
              isVip: false,
            })
          }
        }
      }

      return { songKey: song?.key || song?.songKey || songKey, title, artist, filename: `${title} - ${artist}`, qualities }
    }

    // --- Giải mã file timedLyric (.lrc) của NCT (Thuật toán RC4 với key Lyr1cjust4nct) ---
    decryptTimedLyric(hexData, key = 'Lyr1cjust4nct') {
      if (!hexData || typeof hexData !== 'string') return ''
      const cleanHex = hexData.trim()

      // Nếu đã là text LRC thông thường
      if (cleanHex.includes('[') && cleanHex.includes(']')) return cleanHex
      if (!/^[0-9a-fA-F]+$/.test(cleanHex)) return ''

      try {
        const bytes = new Uint8Array(cleanHex.length / 2)
        for (let i = 0; i < cleanHex.length; i += 2) {
          bytes[i / 2] = parseInt(cleanHex.substr(i, 2), 16)
        }

        // Khởi tạo KSA RC4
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

        // PRGA RC4 giải mã byte stream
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
        console.warn('Lỗi giải mã RC4 timedLyric:', e)
        return ''
      }
    }

    // --- Bóc tách plain text từ định dạng LRC ---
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

    // --- Tìm lyric trong window.__NUXT__ payload hoặc Pinia ---
    findLyricInNuxt(targetKey) {
      // Payload/Pinia của trang chỉ chứa lời của bài đang MỞ hoặc đang PHÁT. Chỉ dùng khi chắc chắn
      // đúng bài — nếu không, bài không có lời (API trả "Data does not exist") sẽ bị gắn nhầm lời bài khác.
      const onSongPage = !targetKey || location.pathname.includes(targetKey)
      const cur = this.getMusicPlayerStore()?.currentMusicInfo
      const isPlaying = !targetKey || (cur && (cur.key === targetKey || cur.songKey === targetKey))

      const payloadData = this.getNuxtPayloadData()

      if (payloadData && typeof payloadData === 'object') {
        // 1. Kiểm tra các key trong payloadData
        for (const [k, val] of Object.entries(payloadData)) {
          if (val?.LyricDetail && (onSongPage || k.includes(targetKey))) return val.LyricDetail
          if (val && typeof val === 'object' && (val.content || val.timedLyric)) {
            if (!targetKey || k.includes(targetKey)) return val
          }
        }
      }

      if (onSongPage && payloadData && typeof payloadData === 'object') {
        // 2. Duyệt đệ quy tìm node chứa LyricDetail hoặc content & timedLyric (chỉ trên trang của chính bài đó)
        const searchNode = (node, depth = 0) => {
          if (!node || typeof node !== 'object' || depth > 5) return null
          if (node.LyricDetail && (node.LyricDetail.content || node.LyricDetail.timedLyric)) {
            return node.LyricDetail
          }
          if ((node.content || node.timedLyric) && (node.keyDecryptLyric || node.lyricId)) {
            return node
          }
          const children = Array.isArray(node) ? node : Object.values(node)
          for (const child of children) {
            const res = searchNode(child, depth + 1)
            if (res) return res
          }
          return null
        }

        const found = searchNode(payloadData)
        if (found) return found
      }

      // 3. Pinia store: lời của bài đang phát (musicPlayer) / bài của trang đang mở (song, lyric)
      const pinia = window.__NUXT__?.pinia
      if (pinia) {
        if (isPlaying && pinia.musicPlayer?.lyric) return pinia.musicPlayer.lyric
        if (onSongPage && pinia.song?.lyric) return pinia.song.lyric
        if (onSongPage && pinia.lyric?.lyricDetail) return pinia.lyric.lyricDetail
      }

      return null
    }

    // --- Lấy và xử lý lời bài hát (API + Nuxt Payload + RC4 Decrypt) ---
    async getLyric(songKey) {
      try {
        let lyricRaw = null
        const app = this.nuxtApp

        // 1. Thử gọi qua Nuxt API: window.useNuxtApp().api.getLyricDetail
        if (app?.api?.getLyricDetail && songKey) {
          try {
            const res = await app.api.getLyricDetail({ songKey, key: songKey })
            if (res?.data && (res.data.content || res.data.timedLyric)) {
              lyricRaw = res.data
            } else if (res?.content || res?.timedLyric) {
              lyricRaw = res
            }
          } catch (e) {
            console.warn('api.getLyricDetail error:', e)
          }
        }

        // 2. Thử tìm trong window.__NUXT__ payload hoặc Pinia
        if (!lyricRaw) {
          lyricRaw = this.findLyricInNuxt(songKey)
        }

        // 3. Fallback bài đang phát nếu không truyền key
        if (!lyricRaw && !songKey) {
          const curInfo = this.getCurrentSongInfo()
          const activeKey = curInfo?.songKey || curInfo?.key
          if (activeKey) {
            return await this.getLyric(activeKey)
          }
        }

        if (!lyricRaw || (!lyricRaw.content && !lyricRaw.timedLyric)) {
          throw new Error('Bài hát này hiện chưa có lời.')
        }

        let lrcContent = ''
        let plainContent = (lyricRaw.content || '').trim()
        const decryptKey = lyricRaw.keyDecryptLyric || 'Lyr1cjust4nct'

        // 4. Tải và giải mã timedLyric (.lrc) nếu có
        if (lyricRaw.timedLyric) {
          try {
            const fileRes = await fetch(lyricRaw.timedLyric)
            if (fileRes.ok) {
              const hexText = await fileRes.text()
              lrcContent = this.decryptTimedLyric(hexText, decryptKey)
            }
          } catch (err) {
            console.warn('Lỗi tải / giải mã file timedLyric:', err)
          }
        }

        // 5. Đồng bộ nội dung giữa LRC và Plain
        if (!plainContent && lrcContent) {
          plainContent = this.parsePlainLyricFromLrc(lrcContent)
        }

        if (!lrcContent && plainContent) {
          lrcContent = plainContent
        }

        return {
          songKey,
          timedLyricUrl: lyricRaw.timedLyric || null,
          lrc: lrcContent,
          plain: plainContent,
          lyricId: lyricRaw.lyricId || null,
        }
      } catch (err) {
        throw err
      }
    }
  }

  const nctAPI = new NctPageAPI()

  window.nctDownloader = {
    getCurrentSong: () => nctAPI.getCurrentSongInfo(),
    getQueue: (playlistKey) => nctAPI.getMusicQueue(playlistKey),
    getSongQualities: (key, title, artist, idx) => nctAPI.getSongQualities(key, title, artist, idx),
    getDownloadLink: (key, quality) => nctAPI.getDownloadLink(key, quality),
    getLyric: (key) => nctAPI.getLyric(key),
    getSongMeta: (key) => nctAPI.getSongMeta(key),
  }
})()
