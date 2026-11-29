// changelog.js - NhacCuaTui Downloader Changelog Interactions
if (typeof browser === 'undefined') {
  var browser = chrome
}

document.addEventListener('DOMContentLoaded', () => {
  // Update version dynamically if running inside extension
  try {
    if (typeof browser !== 'undefined' && browser.runtime && browser.runtime.getManifest) {
      const manifest = browser.runtime.getManifest()
      const versionElems = document.querySelectorAll('.dynamic-version')
      versionElems.forEach((el) => {
        el.textContent = `v${manifest.version}`
      })
    }
  } catch (e) {
    console.debug('Changelog running standalone:', e)
  }
})
