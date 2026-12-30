// One rule for ready-made pictures, shared by next.config.js, the image loader
// and scripts/web-images.js, so a page can never ask for a copy nobody makes.
const WIDTHS = [256, 640, 960]
const FOLDER = 'img'
const RASTER = /\.(?:png|jpe?g|webp|avif)$/i

const bareHost = (hostname) => hostname.replace(/^www\./, '')

const copyName = (file) => (/\.webp$/i.test(file) ? file : `${file}.webp`)

// SVG, GIF, bundled files and pictures on other sites are served exactly as they are.
function webImageUrl(src, width, siteUrl) {
  try {
    const site = new URL(siteUrl)
    const image = new URL(src, site)
    if (bareHost(image.hostname) !== bareHost(site.hostname)) return src
    const file = decodeURIComponent(image.pathname).replace(/\/{2,}/g, '/')
    if (!RASTER.test(file) || file.startsWith('/_next/') || file.startsWith(`/${FOLDER}/`)) {
      return src
    }
    const size = WIDTHS.find((candidate) => candidate >= width) || WIDTHS[WIDTHS.length - 1]
    const path = copyName(file).split('/').map(encodeURIComponent).join('/')
    return `/${FOLDER}/${size}${path}${image.search}`
  } catch {
    return src
  }
}

module.exports = { WIDTHS, FOLDER, RASTER, copyName, webImageUrl }
