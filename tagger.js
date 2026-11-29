// Ghi metadata vào file nhạc: ID3v2.3 cho MP3, Vorbis Comment + PICTURE cho FLAC.
// Không phụ thuộc thư viện ngoài; dùng được trong offscreen document và Node (để test).
;(function (root) {
  'use strict'

  // ---------- Tiện ích byte ----------

  function concat(parts) {
    let total = 0
    for (const p of parts) total += p.length
    const out = new Uint8Array(total)
    let off = 0
    for (const p of parts) {
      out.set(p instanceof Uint8Array ? p : Uint8Array.from(p), off)
      off += p.length
    }
    return out
  }

  // Chỉ giữ ký tự ASCII in được (dùng cho MIME, URL, năm, mã ngôn ngữ)
  function ascii(str) {
    const s = String(str || '').replace(/[^\x20-\x7e]/g, '')
    const out = new Uint8Array(s.length)
    for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i)
    return out
  }

  function utf8(str) {
    return new TextEncoder().encode(String(str || ''))
  }

  // UTF-16LE có BOM, tùy chọn kết thúc bằng 00 00
  function utf16(str, terminate = false) {
    const s = String(str || '')
    const out = new Uint8Array(2 + s.length * 2 + (terminate ? 2 : 0))
    out[0] = 0xff
    out[1] = 0xfe
    for (let i = 0; i < s.length; i++) {
      const c = s.charCodeAt(i)
      out[2 + i * 2] = c & 0xff
      out[3 + i * 2] = c >> 8
    }
    return out
  }

  const be32 = (n) => [(n >>> 24) & 0xff, (n >>> 16) & 0xff, (n >>> 8) & 0xff, n & 0xff]
  const le32 = (n) => [n & 0xff, (n >>> 8) & 0xff, (n >>> 16) & 0xff, (n >>> 24) & 0xff]
  const syncsafe = (n) => [(n >>> 21) & 0x7f, (n >>> 14) & 0x7f, (n >>> 7) & 0x7f, n & 0x7f]
  const clean = (v) => (v == null ? '' : String(v).trim())

  // ---------- MP3 / ID3v2.3 ----------

  function id3Frame(id, body) {
    return concat([ascii(id), be32(body.length), [0, 0], body])
  }

  function id3Text(id, value) {
    return id3Frame(id, concat([[0x01], utf16(value)]))
  }

  // Đọc ảnh bìa (APIC) có sẵn trong tag ID3v2.3/2.4 đầu file — thường nét hơn ảnh trên CDN NCT
  function readId3Cover(bytes) {
    try {
      if (!(bytes[0] === 0x49 && bytes[1] === 0x44 && bytes[2] === 0x33)) return null
      const ver = bytes[3]
      if (ver !== 3 && ver !== 4) return null
      const flags = bytes[5]
      if (flags & 0x80) return null // unsynchronisation: bỏ qua cho an toàn
      const tagSize = ((bytes[6] & 0x7f) << 21) | ((bytes[7] & 0x7f) << 14) | ((bytes[8] & 0x7f) << 7) | (bytes[9] & 0x7f)
      const end = Math.min(bytes.length, 10 + tagSize)
      let off = 10
      if (flags & 0x40) {
        const ext = (bytes[10] << 24) | (bytes[11] << 16) | (bytes[12] << 8) | bytes[13]
        off += ver === 4 ? (((bytes[10] & 0x7f) << 21) | ((bytes[11] & 0x7f) << 14) | ((bytes[12] & 0x7f) << 7) | (bytes[13] & 0x7f)) : ext + 4
      }
      let best = null
      while (off + 10 <= end) {
        const id = String.fromCharCode(bytes[off], bytes[off + 1], bytes[off + 2], bytes[off + 3])
        if (!/^[A-Z0-9]{4}$/.test(id)) break // tới vùng padding
        const size = ver === 4
          ? ((bytes[off + 4] & 0x7f) << 21) | ((bytes[off + 5] & 0x7f) << 14) | ((bytes[off + 6] & 0x7f) << 7) | (bytes[off + 7] & 0x7f)
          : ((bytes[off + 4] << 24) | (bytes[off + 5] << 16) | (bytes[off + 6] << 8) | bytes[off + 7]) >>> 0
        const fflags = bytes[off + 9]
        const body = bytes.subarray(off + 10, Math.min(end, off + 10 + size))
        off += 10 + size
        if (id !== 'APIC' || fflags & 0x0f || body.length < 4) continue // bỏ frame nén/mã hóa

        const enc = body[0]
        let p = 1
        let mime = ''
        while (p < body.length && body[p] !== 0) mime += String.fromCharCode(body[p++])
        p++
        const picType = body[p++]
        if (enc === 1 || enc === 2) {
          while (p + 1 < body.length && !(body[p] === 0 && body[p + 1] === 0)) p += 2
          p += 2
        } else {
          while (p < body.length && body[p] !== 0) p++
          p++
        }
        const data = body.subarray(p)
        if (data.length < 100) continue
        if (!mime || mime === '-->') continue
        if (!mime.includes('/')) mime = `image/${mime.toLowerCase() === 'jpg' ? 'jpeg' : mime.toLowerCase()}`
        const cand = { data, mime, picType }
        if (!best || (picType === 3 && best.picType !== 3)) best = cand
      }
      return best
    } catch (e) {
      return null
    }
  }

  // Bỏ mọi tag ID3v2 ở đầu file và ID3v1 ở cuối file
  function stripId3(bytes) {
    let start = 0
    while (
      bytes.length >= start + 10 &&
      bytes[start] === 0x49 && bytes[start + 1] === 0x44 && bytes[start + 2] === 0x33
    ) {
      const size =
        ((bytes[start + 6] & 0x7f) << 21) |
        ((bytes[start + 7] & 0x7f) << 14) |
        ((bytes[start + 8] & 0x7f) << 7) |
        (bytes[start + 9] & 0x7f)
      const footer = bytes[start + 5] & 0x10 ? 10 : 0
      start += 10 + size + footer
    }
    let end = bytes.length
    if (end - start >= 128 && bytes[end - 128] === 0x54 && bytes[end - 127] === 0x41 && bytes[end - 126] === 0x47) {
      end -= 128
    }
    if (start >= end) throw new Error('File MP3 không có dữ liệu âm thanh')
    return bytes.subarray(start, end)
  }

  function looksLikeMpeg(audio) {
    const limit = Math.min(audio.length - 1, 64 * 1024)
    for (let i = 0; i < limit; i++) {
      if (audio[i] === 0xff && (audio[i + 1] & 0xe0) === 0xe0) return true
    }
    return false
  }

  // cover: ảnh bìa bài hát lấy từ NCT. Nếu không có thì giữ ảnh đang nhúng trong file
  // (lưu ý: NCT thường nhúng sẵn logo mặc định giống nhau cho mọi bài, nên ưu tiên ảnh từ NCT).
  function tagMp3(bytes, tags = {}, newCover = null) {
    const cover = newCover?.data?.length ? newCover : readId3Cover(bytes)
    const audio = stripId3(bytes)
    if (!looksLikeMpeg(audio)) throw new Error('Dữ liệu tải về không phải MP3')

    const frames = []
    const text = [
      ['TIT2', tags.title],
      ['TPE1', tags.artist],
      ['TALB', tags.album],
      ['TPE2', tags.albumArtist],
      ['TCON', tags.genre],
      ['TPUB', tags.publisher],
    ]
    for (const [id, v] of text) if (clean(v)) frames.push(id3Text(id, clean(v)))
    if (/^\d{4}$/.test(clean(tags.year))) frames.push(id3Frame('TYER', concat([[0x00], ascii(tags.year)])))
    if (clean(tags.url)) frames.push(id3Frame('WOAS', ascii(tags.url)))
    if (clean(tags.lyrics)) {
      // USLT: encoding, ngôn ngữ (3 byte), mô tả rỗng (UTF-16 kết thúc 00 00), nội dung
      frames.push(id3Frame('USLT', concat([[0x01], ascii('vie'), utf16('', true), utf16(clean(tags.lyrics))])))
    }
    if (cover?.data?.length) {
      // APIC: encoding ISO, MIME\0, loại ảnh 3 (bìa trước), mô tả rỗng \0, dữ liệu ảnh
      frames.push(id3Frame('APIC', concat([[0x00], ascii(cover.mime || 'image/jpeg'), [0x00], [0x03], [0x00], cover.data])))
    }

    const padding = new Uint8Array(1000) // bội số của 10 để các trình đọc duyệt padding theo frame không báo lỗi
    const body = concat([...frames, padding])
    const header = concat([ascii('ID3'), [0x03, 0x00, 0x00], syncsafe(body.length)])
    return concat([header, body, audio])
  }

  // ---------- FLAC ----------

  function flacBlockHeader(type, length, isLast) {
    if (length > 0xffffff) throw new Error('Khối metadata FLAC quá lớn')
    return [(isLast ? 0x80 : 0) | type, (length >>> 16) & 0xff, (length >>> 8) & 0xff, length & 0xff]
  }

  function vorbisComment(vendor, fields) {
    const parts = []
    const v = utf8(vendor)
    parts.push(le32(v.length), v, le32(fields.length))
    for (const f of fields) {
      const b = utf8(f)
      parts.push(le32(b.length), b)
    }
    return concat(parts)
  }

  function flacPicture(cover) {
    const mime = ascii(cover.mime || 'image/jpeg')
    return concat([
      be32(3), // bìa trước
      be32(mime.length), mime,
      be32(0), // mô tả rỗng
      be32(cover.width || 0), be32(cover.height || 0), be32(24), be32(0),
      be32(cover.data.length), cover.data,
    ])
  }

  function tagFlac(bytes, tags = {}, newCover = null) {
    if (!(bytes[0] === 0x66 && bytes[1] === 0x4c && bytes[2] === 0x61 && bytes[3] === 0x43)) {
      throw new Error('Dữ liệu tải về không phải FLAC')
    }

    let off = 4
    let isLast = false
    let vendor = 'NCT Downloader'
    const keep = []
    const pictures = [] // giữ nguyên ảnh bìa gốc trong file
    while (!isLast) {
      if (off + 4 > bytes.length) throw new Error('File FLAC bị cắt cụt')
      const h = bytes[off]
      isLast = !!(h & 0x80)
      const type = h & 0x7f
      const len = (bytes[off + 1] << 16) | (bytes[off + 2] << 8) | bytes[off + 3]
      if (off + 4 + len > bytes.length) throw new Error('File FLAC bị cắt cụt')
      const body = bytes.subarray(off + 4, off + 4 + len)
      if (type === 4 && len >= 4) {
        const vlen = body[0] | (body[1] << 8) | (body[2] << 16) | (body[3] << 24)
        if (vlen > 0 && 4 + vlen <= len) vendor = new TextDecoder().decode(body.subarray(4, 4 + vlen))
      } else if (type === 6) {
        pictures.push({ type, body })
      } else if (type !== 1 && type !== 127) {
        keep.push({ type, body }) // giữ STREAMINFO, SEEKTABLE, CUESHEET, APPLICATION...
      }
      off += 4 + len
    }
    if (!keep.length || keep[0].type !== 0) throw new Error('FLAC thiếu STREAMINFO')

    const fields = []
    const add = (k, v) => { if (clean(v)) fields.push(`${k}=${clean(v)}`) }
    add('TITLE', tags.title)
    add('ARTIST', tags.artist)
    add('ALBUM', tags.album)
    add('ALBUMARTIST', tags.albumArtist)
    add('DATE', tags.year)
    add('GENRE', tags.genre)
    add('ORGANIZATION', tags.publisher)
    add('LABEL', tags.publisher)
    add('CONTACT', tags.url)
    add('LYRICS', tags.lyrics)

    const blocks = [...keep, { type: 4, body: vorbisComment(vendor, fields) }]
    if (newCover?.data?.length && newCover.data.length < 0xff0000) {
      blocks.push({ type: 6, body: flacPicture(newCover) })
    } else {
      blocks.push(...pictures)
    }
    blocks.push({ type: 1, body: new Uint8Array(1024) })

    const parts = [ascii('fLaC')]
    blocks.forEach((b, i) => {
      parts.push(flacBlockHeader(b.type, b.body.length, i === blocks.length - 1), b.body)
    })
    parts.push(bytes.subarray(off))
    return concat(parts)
  }

  const api = { tagMp3, tagFlac, stripId3, readId3Cover }
  root.NctTagger = api
  if (typeof module !== 'undefined' && module.exports) module.exports = api
})(typeof self !== 'undefined' ? self : globalThis)
