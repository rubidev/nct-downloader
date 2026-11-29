// Offscreen document: tải file nhạc vào bộ nhớ, ghi metadata, tạo blob URL cho chrome.downloads.
// (Service worker MV3 không tạo được blob URL nên phần này phải chạy ở đây.)
if (typeof browser === 'undefined') {
  var browser = chrome
}

const COVER_MAX_SIZE = 1000

browser.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (!msg || msg.target !== 'nct-offscreen') return false

  if (msg.action === 'build_tagged') {
    buildTagged(msg)
      .then((res) => sendResponse(res))
      .catch((err) => sendResponse({ success: false, error: err?.message || String(err) }))
    return true
  }

  if (msg.action === 'revoke_blob') {
    try { URL.revokeObjectURL(msg.blobUrl) } catch (e) {}
    sendResponse({ success: true })
    return false
  }

  return false
})

async function buildTagged({ jobId, url, format, tags, coverUrls }) {
  const [audio, cover] = await Promise.all([
    fetchAudio(url, jobId),
    fetchCover(coverUrls || []),
  ])

  // Xác định định dạng theo dữ liệu thật, không theo chất lượng đã chọn
  const isFlac = audio[0] === 0x66 && audio[1] === 0x4c && audio[2] === 0x61 && audio[3] === 0x43
  const actual = isFlac ? 'flac' : 'mp3'

  const tagged = isFlac
    ? NctTagger.tagFlac(audio, tags, cover)
    : NctTagger.tagMp3(audio, tags, cover)

  const blob = new Blob([tagged], { type: isFlac ? 'audio/flac' : 'audio/mpeg' })
  return { success: true, blobUrl: URL.createObjectURL(blob), format: actual, size: blob.size, hasCover: !!cover }
}

async function fetchAudio(url, jobId) {
  const res = await fetch(url, { credentials: 'include' })
  if (!res.ok) throw new Error(`HTTP ${res.status}`)
  const type = res.headers.get('content-type') || ''
  if (/text\/html|application\/json/i.test(type)) throw new Error('Máy chủ không trả về file nhạc')

  const total = parseInt(res.headers.get('content-length') || '0', 10)
  if (!res.body?.getReader) return new Uint8Array(await res.arrayBuffer())

  const reader = res.body.getReader()
  const chunks = []
  let received = 0
  let lastPct = -1
  while (true) {
    const { done, value } = await reader.read()
    if (done) break
    chunks.push(value)
    received += value.length
    if (total > 0) {
      const pct = Math.floor((received / total) * 100)
      if (pct >= lastPct + 3) {
        lastPct = pct
        browser.runtime.sendMessage({ action: 'nct_tag_progress', jobId, progress: pct }).catch(() => {})
      }
    }
  }

  const out = new Uint8Array(received)
  let off = 0
  for (const c of chunks) {
    out.set(c, off)
    off += c.length
  }
  return out
}

// Ảnh bìa NCT thường là WebP → chuyển sang JPEG để mọi trình phát / Windows đều đọc được
async function fetchCover(urls) {
  for (const u of urls) {
    try {
      const res = await fetch(u)
      if (!res.ok) continue
      const bitmap = await createImageBitmap(await res.blob())
      const scale = Math.min(1, COVER_MAX_SIZE / Math.max(bitmap.width, bitmap.height))
      const w = Math.max(1, Math.round(bitmap.width * scale))
      const h = Math.max(1, Math.round(bitmap.height * scale))
      const canvas = new OffscreenCanvas(w, h)
      const ctx = canvas.getContext('2d')
      ctx.fillStyle = '#ffffff'
      ctx.fillRect(0, 0, w, h)
      ctx.drawImage(bitmap, 0, 0, w, h)
      bitmap.close?.()
      const jpeg = await canvas.convertToBlob({ type: 'image/jpeg', quality: 0.92 })
      return { data: new Uint8Array(await jpeg.arrayBuffer()), mime: 'image/jpeg', width: w, height: h }
    } catch (e) {
      // thử URL tiếp theo
    }
  }
  return null
}
