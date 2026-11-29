// Tạo bộ icon NCT Downloader từ một thiết kế gốc (Material 3):
//   nốt nhạc trắng trên nền xanh Google + huy hiệu "tải xuống" ở góc.
// Sinh ra: assets/icon.svg + icon-16/48/128/512.png (extension),
//          mipmap-*/ic_launcher.png (Android < 8), icon thích ứng + đơn sắc (Android 8+ / 13+).
// Chạy: node android/tools/make-icons.js   (cần gói @resvg/resvg-js)
const fs = require('fs')
const path = require('path')
const { Resvg } = require(process.env.RESVG_PATH || '@resvg/resvg-js')

const ROOT = path.resolve(__dirname, '..', '..') // thư mục extension
const RES = path.join(ROOT, 'android', 'app', 'src', 'main', 'res')

// ---------- Hình khối (hệ toạ độ 512) ----------
const C = {
  bgFrom: '#4285f4',
  bgTo: '#0b57d0',
  ring: '#1e67dd', // màu nền tại vị trí huy hiệu → tạo khe hở quanh huy hiệu
  badge: '#d3e3fd',
  arrow: '#0842a0',
  white: '#ffffff',
}
// Material "music_note" (lưới 24) và "download" (lưới 24)
const NOTE = 'M12 3v10.55c-.59-.34-1.27-.55-2-.55-2.21 0-4 1.79-4 4s1.79 4 4 4 4-1.79 4-4V7h4V3h-6z'
const ARROW = 'M5 20h14v-2H5v2zM19 9h-4V3H9v6H5l7 7 7-7z'
const NOTE_T = { x: 39, y: 45, s: 13 }      // nốt nhạc: x 117–273, y 84–318
const BADGE = { cx: 303, cy: 337, r: 88, ring: 104 }
const ARROW_T = { x: BADGE.cx - 12 * 6.2, y: BADGE.cy - 11.5 * 6.2, s: 6.2 }

const circlePath = (cx, cy, r) => `M${cx - r},${cy}a${r},${r} 0 1,0 ${2 * r},0a${r},${r} 0 1,0 ${-2 * r},0z`

function glyphsSvg() {
  return [
    `<path fill="${C.white}" transform="translate(${NOTE_T.x} ${NOTE_T.y}) scale(${NOTE_T.s})" d="${NOTE}"/>`,
    `<circle cx="${BADGE.cx}" cy="${BADGE.cy}" r="${BADGE.ring}" fill="${C.ring}"/>`,
    `<circle cx="${BADGE.cx}" cy="${BADGE.cy}" r="${BADGE.r}" fill="${C.badge}"/>`,
    `<path fill="${C.arrow}" transform="translate(${ARROW_T.x.toFixed(2)} ${ARROW_T.y.toFixed(2)}) scale(${ARROW_T.s})" d="${ARROW}"/>`,
  ].join('\n  ')
}

// Icon vuông bo góc (extension, launcher Android cũ). inset = lề trong suốt quanh hình
function squareSvg({ inset = 0, radius = 120 } = {}) {
  const size = 512 - inset * 2
  const k = size / 512
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512" width="512" height="512">
  <defs>
    <linearGradient id="bg" x1="0" y1="0" x2="512" y2="512" gradientUnits="userSpaceOnUse">
      <stop offset="0" stop-color="${C.bgFrom}"/>
      <stop offset="1" stop-color="${C.bgTo}"/>
    </linearGradient>
  </defs>
  <g transform="translate(${inset} ${inset}) scale(${k})">
  <rect width="512" height="512" rx="${radius}" fill="url(#bg)"/>
  ${glyphsSvg()}
  </g>
</svg>
`
}

function png(svg, size) {
  return new Resvg(svg, { fitTo: { mode: 'width', value: size } }).render().asPng()
}

// ---------- Xuất cho extension ----------
const master = squareSvg()
fs.writeFileSync(path.join(ROOT, 'assets', 'icon.svg'), master)
for (const s of [16, 48, 128, 512]) {
  // 16px: bo góc ít hơn cho rõ nét trên thanh công cụ
  const svg = s === 16 ? squareSvg({ radius: 96 }) : master
  fs.writeFileSync(path.join(ROOT, 'assets', `icon-${s}.png`), png(svg, s))
}

// ---------- Launcher Android < 8 (PNG, chừa lề 4/48 như chuẩn Material) ----------
const legacyLauncher = squareSvg({ inset: 22, radius: 112 })
const DENSITIES = { mdpi: 48, hdpi: 72, xhdpi: 96, xxhdpi: 144, xxxhdpi: 192 }
for (const [d, s] of Object.entries(DENSITIES)) {
  const dir = path.join(RES, `mipmap-${d}`)
  fs.mkdirSync(dir, { recursive: true })
  fs.writeFileSync(path.join(dir, 'ic_launcher.png'), png(legacyLauncher, s))
}

// ---------- Icon thích ứng Android 8+ (vector 108dp; vùng an toàn là vòng tròn 66dp) ----------
// Thu nhóm hình (rộng ~280, cao ~345 trên lưới 512) vào giữa khung 108 với hệ số 0.15
const AK = 0.15
const AT = (108 - 512 * AK) / 2
const vGroup = (inner) =>
  `    <group android:translateX="${AT.toFixed(3)}" android:translateY="${AT.toFixed(3)}" android:scaleX="${AK}" android:scaleY="${AK}">\n${inner}\n    </group>`
const vNote = `        <group android:translateX="${NOTE_T.x}" android:translateY="${NOTE_T.y}" android:scaleX="${NOTE_T.s}" android:scaleY="${NOTE_T.s}">
            <path android:fillColor="FILL" android:pathData="${NOTE}"/>
        </group>`
const vArrow = (fill) => `        <group android:translateX="${ARROW_T.x.toFixed(2)}" android:translateY="${ARROW_T.y.toFixed(2)}" android:scaleX="${ARROW_T.s}" android:scaleY="${ARROW_T.s}">
            <path android:fillColor="${fill}" android:pathData="${ARROW}"/>
        </group>`

const foreground = `<?xml version="1.0" encoding="utf-8"?>
<!-- Tự sinh bởi android/tools/make-icons.js -->
<vector xmlns:android="http://schemas.android.com/apk/res/android"
    android:width="108dp" android:height="108dp" android:viewportWidth="108" android:viewportHeight="108">
${vGroup([
  vNote.replace('FILL', C.white),
  `        <path android:fillColor="${C.ring}" android:pathData="${circlePath(BADGE.cx, BADGE.cy, BADGE.ring)}"/>`,
  `        <path android:fillColor="${C.badge}" android:pathData="${circlePath(BADGE.cx, BADGE.cy, BADGE.r)}"/>`,
  vArrow(C.arrow),
].join('\n'))}
</vector>
`

const background = `<?xml version="1.0" encoding="utf-8"?>
<!-- Tự sinh bởi android/tools/make-icons.js -->
<vector xmlns:android="http://schemas.android.com/apk/res/android"
    xmlns:aapt="http://schemas.android.com/aapt"
    android:width="108dp" android:height="108dp" android:viewportWidth="108" android:viewportHeight="108">
    <path android:pathData="M0,0h108v108h-108z">
        <aapt:attr name="android:fillColor">
            <gradient android:type="linear" android:startX="0" android:startY="0" android:endX="108" android:endY="108">
                <item android:offset="0" android:color="${C.bgFrom}"/>
                <item android:offset="1" android:color="${C.bgTo}"/>
            </gradient>
        </aapt:attr>
    </path>
</vector>
`

// Đơn sắc (Android 13 "themed icons"): nốt nhạc + huy hiệu, mũi tên là lỗ khoét (evenOdd)
const monochrome = `<?xml version="1.0" encoding="utf-8"?>
<!-- Tự sinh bởi android/tools/make-icons.js -->
<vector xmlns:android="http://schemas.android.com/apk/res/android"
    android:width="108dp" android:height="108dp" android:viewportWidth="108" android:viewportHeight="108">
${vGroup([
  vNote.replace('FILL', '#ffffff'),
  // Vòng tròn huy hiệu + mũi tên chung một path (toạ độ lưới 24 của mũi tên) → mũi tên thành lỗ khoét
  `        <group android:translateX="${ARROW_T.x.toFixed(2)}" android:translateY="${ARROW_T.y.toFixed(2)}" android:scaleX="${ARROW_T.s}" android:scaleY="${ARROW_T.s}">
            <path android:fillColor="#ffffff" android:fillType="evenOdd" android:pathData="${circlePath(12, 11.5, +(BADGE.r / ARROW_T.s).toFixed(3))}${ARROW}"/>
        </group>`,
].join('\n'))}
</vector>
`

const drawable = path.join(RES, 'drawable')
fs.mkdirSync(drawable, { recursive: true })
fs.writeFileSync(path.join(drawable, 'ic_launcher_foreground.xml'), foreground)
fs.writeFileSync(path.join(drawable, 'ic_launcher_background.xml'), background)
fs.writeFileSync(path.join(drawable, 'ic_launcher_monochrome.xml'), monochrome)

const anydpi = path.join(RES, 'mipmap-anydpi-v26')
fs.mkdirSync(anydpi, { recursive: true })
fs.writeFileSync(path.join(anydpi, 'ic_launcher.xml'), `<?xml version="1.0" encoding="utf-8"?>
<adaptive-icon xmlns:android="http://schemas.android.com/apk/res/android">
    <background android:drawable="@drawable/ic_launcher_background"/>
    <foreground android:drawable="@drawable/ic_launcher_foreground"/>
    <monochrome android:drawable="@drawable/ic_launcher_monochrome"/>
</adaptive-icon>
`)

console.log('icons written')
