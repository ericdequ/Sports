// Reads every finished page after the build. The build fails if a page would use the paid
// per-view optimizer or asks for a ready-made copy that was not made.
const fs = require('node:fs')
const path = require('node:path')
const { FOLDER, RASTER } = require('../lib/web-images')

const PAID = /(?<![\w.-])\/_next\/image\?/
const COPY = new RegExp(`(?<![\\w.-])/${FOLDER}/\\d+/[^"\\s,)\\\\]+`, 'g')

const fromHtml = (text) => text.replace(/&#x27;|&#39;/g, "'").replace(/&amp;/g, '&')

function listPages(dir) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const file = path.join(dir, entry.name)
    if (entry.isDirectory()) return listPages(file)
    return entry.name.endsWith('.html') ? [file] : []
  })
}

function verifyWebImages({ root }) {
  const pagesDir = path.join(root, '.next', 'server', 'pages')
  const publicDir = path.join(root, 'public')
  const pages = listPages(pagesDir)
  const copies = new Set()
  const paid = []
  for (const page of pages) {
    const html = fs.readFileSync(page, 'utf8')
    if (PAID.test(html)) paid.push(path.relative(pagesDir, page))
    for (const [url] of html.matchAll(COPY)) copies.add(fromHtml(url).split('?')[0])
  }

  const notMade = []
  const noOriginal = []
  for (const url of copies) {
    const file = decodeURIComponent(url)
    if (fs.existsSync(path.join(publicDir, file))) continue
    const original = file.replace(/^\/[^/]+\/\d+/, '')
    const names = [original, original.replace(/\.webp$/, '')].filter((name) => RASTER.test(name))
    const exists = names.some((name) => fs.existsSync(path.join(publicDir, name)))
    ;(exists ? notMade : noOriginal).push(url)
  }
  return { pages: pages.length, copies: copies.size, paid, notMade, noOriginal }
}

module.exports = { verifyWebImages }

if (require.main === module) {
  const result = verifyWebImages({ root: path.resolve(__dirname, '..') })
  const { pages, copies, paid, notMade, noOriginal } = result
  console.log(`web-images: ${pages} pages checked, ${copies} picture links`)
  if (noOriginal.length) {
    console.log(`web-images: ${noOriginal.length} links to pictures this site does not have`)
    console.log(noOriginal.join('\n'))
  }
  if (!pages || paid.length || notMade.length) {
    console.error('web-images: check failed', { paid, notMade })
    process.exit(1)
  }
}
