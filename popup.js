// Cross-browser compatibility
if (typeof browser === 'undefined') {
  var browser = chrome
}

const i18n = (key, ...subs) => {
  try {
    const msg = browser.i18n.getMessage(key, subs.length ? subs : undefined)
    return msg || key
  } catch (e) {
    return key
  }
}

function localizeHtml() {
  document.querySelectorAll('[data-i18n]').forEach((el) => {
    const key = el.getAttribute('data-i18n')
    const msg = i18n(key)
    if (msg && msg !== key) el.textContent = msg
  })
  document.querySelectorAll('[data-i18n-html]').forEach((el) => {
    const key = el.getAttribute('data-i18n-html')
    const msg = i18n(key)
    if (msg && msg !== key) el.innerHTML = msg
  })
  document.querySelectorAll('[data-i18n-title]').forEach((el) => {
    const key = el.getAttribute('data-i18n-title')
    const msg = i18n(key)
    if (msg && msg !== key) el.title = msg
  })
}

document.addEventListener('DOMContentLoaded', async () => {
  localizeHtml()

  // Dynamic version
  try {
    const versionEl = document.getElementById('popup-version')
    if (versionEl && browser?.runtime?.getManifest) {
      versionEl.textContent = `v${browser.runtime.getManifest().version}`
    }
  } catch (e) {}

  // Các công tắc tùy chọn tải (mặc định: bật)
  const toggles = [
    ['opt-auto-lrc', 'nct_auto_lrc'],
    ['opt-full-meta', 'nct_full_meta'],
  ]
  let stored = {}
  try {
    stored = await browser.storage.local.get(toggles.map(([, key]) => key))
  } catch (e) {}
  for (const [id, key] of toggles) {
    const el = document.getElementById(id)
    if (!el) continue
    el.checked = stored[key] !== false
    el.addEventListener('change', () => {
      browser.storage.local.set({ [key]: el.checked })
    })
  }

  // Open Changelog button
  const changelogBtn = document.getElementById('btn-changelog')
  if (changelogBtn) {
    changelogBtn.addEventListener('click', () => {
      browser.tabs.create({
        url: browser.runtime.getURL('changelog.html'),
      })
    })
  }
})
