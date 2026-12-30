// Makes small WebP copies of every picture in public/ before the site is built.
// Pages use these files, so the host never resizes a picture per visit.
// Copies are kept in .next/cache between builds: only new or changed pictures cost time.
const crypto = require('node:crypto')
const fs = require('node:fs')
const { createRequire } = require('node:module')
const os = require('node:os')
const path = require('node:path')
const { WIDTHS, FOLDER, RASTER, copyName } = require('../lib/web-images')

const WEBP = { quality: 74 }
const RECIPE = JSON.stringify({ version: 1, WEBP })

// Next.js installs sharp itself; use that copy when the site does not list its own.
function loadSharp() {
  for (const from of [__filename, require.resolve('next/package.json')]) {
    try {
      return createRequire(from)('sharp')
    } catch (error) {
      if (error.code !== 'MODULE_NOT_FOUND') throw error
    }
  }
  throw new Error('web-images: sharp is not installed, so pictures cannot be prepared')
}

function listPictures(publicDir, dir = publicDir) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const file = path.join(dir, entry.name)
    if (entry.isDirectory()) {
      return file === path.join(publicDir, FOLDER) ? [] : listPictures(publicDir, file)
    }
    return RASTER.test(entry.name) ? [file] : []
  })
}

// An animated picture becomes a still copy; components/Image.js decides when to play the original.
async function shrink(sharp, source, width) {
  const { width: sourceWidth, format } = await sharp(source).metadata()
  const copy = await sharp(source)
    .rotate()
    .resize({ width, withoutEnlargement: true })
    .webp(WEBP)
    .toBuffer()
  const alreadySmall = format === 'webp' && sourceWidth <= width && source.length <= copy.length
  return alreadySmall ? source : copy
}

async function buildWebImages({ root, sharp = loadSharp(), log = console.log }) {
  const started = Date.now()
  const publicDir = path.join(root, 'public')
  const outDir = path.join(publicDir, FOLDER)
  const cacheDir = path.join(root, '.next', 'cache', 'web-images')
  fs.rmSync(outDir, { recursive: true, force: true })
  fs.mkdirSync(cacheDir, { recursive: true })

  const pictures = listPictures(publicDir)
  const queue = [...pictures]
  const wanted = new Set()
  let made = 0

  const worker = async () => {
    for (let file = queue.pop(); file; file = queue.pop()) {
      const source = fs.readFileSync(file)
      const id = crypto.createHash('sha256').update(RECIPE).update(source).digest('hex')
      for (const width of WIDTHS) {
        const cached = path.join(cacheDir, `${id}-${width}.webp`)
        wanted.add(path.basename(cached))
        if (!fs.existsSync(cached)) {
          let copy = source
          try {
            copy = await shrink(sharp, source, width)
          } catch (error) {
            log(`web-images: kept ${path.relative(root, file)} as it is (${error.message})`)
          }
          const partial = `${cached}.${process.pid}`
          fs.writeFileSync(partial, copy)
          fs.renameSync(partial, cached)
          made += 1
        }
        const target = path.join(outDir, String(width), copyName(path.relative(publicDir, file)))
        fs.mkdirSync(path.dirname(target), { recursive: true })
        fs.copyFileSync(cached, target)
      }
    }
  }
  await Promise.all(Array.from({ length: Math.max(1, os.cpus().length) }, worker))

  // Forget copies of pictures that were deleted or replaced.
  for (const name of fs.readdirSync(cacheDir)) {
    if (!wanted.has(name)) fs.rmSync(path.join(cacheDir, name))
  }
  const result = { pictures: pictures.length, made, seconds: (Date.now() - started) / 1000 }
  log(`web-images: ${result.pictures} pictures ready, ${made} new copies, ${result.seconds}s`)
  return result
}

module.exports = { buildWebImages, listPictures }

if (require.main === module) {
  buildWebImages({ root: path.resolve(__dirname, '..') }).catch((error) => {
    console.error(error)
    process.exit(1)
  })
}
