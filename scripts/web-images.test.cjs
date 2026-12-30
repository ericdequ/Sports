const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const test = require('node:test')
const site = require('../data/siteMetadata')
const { WIDTHS, webImageUrl } = require('../lib/web-images')
const { verifyWebImages } = require('./verify-web-images')
const { buildWebImages, listPictures } = require('./web-images')

const root = path.resolve(__dirname, '..')

test('no page can reach the paid per-view image optimizer', () => {
  const { images } = require('../next.config')
  assert.equal(images.loader, 'custom')
  assert.ok(fs.existsSync(path.join(root, images.loaderFile)))
  assert.deepEqual([...images.imageSizes, ...images.deviceSizes], WIDTHS)
  assert.doesNotMatch(webImageUrl('/a.png', 640, site.siteUrl), /_next\/image/)
})

test('own pictures point at the smallest copy that is large enough', () => {
  const url = (src, width) => webImageUrl(src, width, 'https://www.example.com')
  assert.equal(url('/a.webp', 256), '/img/256/a.webp')
  assert.equal(url('/a.png', 640), '/img/640/a.png.webp')
  assert.equal(url('/a.png', 1920), '/img/960/a.png.webp')
  assert.equal(url('https://example.com/art/./a.webp?v=2', 640), '/img/640/art/a.webp?v=2')
  assert.equal(url('/art//My Photo, one.PNG', 640), '/img/640/art/My%20Photo%2C%20one.PNG.webp')
  assert.equal(url('/art/My%20Photo.png', 640), '/img/640/art/My%20Photo.png.webp')
})

test('everything else is served exactly as it is', () => {
  for (const src of [
    'https://other.example/a.webp',
    '/logo.svg',
    '/moving.gif',
    '/_next/static/media/logo.123.png',
    '/img/640/a.webp',
    'data:image/png;base64,AAAA',
    '/broken%E0%A4%A.png',
  ]) {
    assert.equal(webImageUrl(src, 640, 'https://www.example.com'), src)
  }
})

test('every picture gets a copy at the address the pages use, once', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'web-images-'))
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }))
  const names = ['a.webp', 'art/My Photo, one.PNG', 'art/broken.jpg']
  for (const name of names) {
    fs.mkdirSync(path.dirname(path.join(dir, 'public', name)), { recursive: true })
    fs.writeFileSync(path.join(dir, 'public', name), name)
  }
  let calls = 0
  const sharp = (source) => {
    if (source.toString().includes('broken')) throw new Error('unreadable')
    const chain = {
      metadata: async () => ({ width: 2000, format: 'png' }),
      rotate: () => chain,
      resize: () => chain,
      webp: () => chain,
      toBuffer: async () => {
        calls += 1
        return Buffer.from(`copy ${calls}`)
      },
    }
    return chain
  }
  const run = () => buildWebImages({ root: dir, sharp, log: () => {} })
  assert.equal((await run()).made, 9)
  for (const name of names) {
    for (const width of WIDTHS) {
      const url = webImageUrl(`/${name}`, width, 'https://www.example.com')
      assert.ok(fs.existsSync(path.join(dir, 'public', decodeURIComponent(url))), url)
    }
  }
  const broken = path.join(dir, 'public/img/640/art/broken.jpg.webp')
  assert.equal(fs.readFileSync(broken, 'utf8'), 'art/broken.jpg')
  assert.equal((await run()).made, 0)
  assert.equal(calls, 6)
  fs.rmSync(path.join(dir, 'public/a.webp'))
  await run()
  assert.equal(fs.existsSync(path.join(dir, 'public/img/640/a.webp')), false)
  assert.equal(fs.readdirSync(path.join(dir, '.next/cache/web-images')).length, 6)
})

test('two pictures never share one copy', () => {
  const publicDir = path.join(root, 'public')
  const urls = listPictures(publicDir).map((file) => {
    const src = path.relative(publicDir, file).split(path.sep).map(encodeURIComponent).join('/')
    return webImageUrl(`/${src}`, 640, site.siteUrl)
  })
  assert.ok(urls.length)
  assert.equal(new Set(urls).size, urls.length)
  assert.ok(urls.every((url) => url.startsWith('/img/640/')))
})

test('the check after the build catches live resizing and copies nobody made', (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'web-images-'))
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }))
  const write = (name, text) => {
    fs.mkdirSync(path.dirname(path.join(dir, name)), { recursive: true })
    fs.writeFileSync(path.join(dir, name), text)
  }
  write('public/a.png', 'a')
  write("public/img/640/it's a.webp", 'copy')
  write(
    '.next/server/pages/ok.html',
    `<img srcSet="/img/640/it&#x27;s%20a.webp 640w, /img/960/a.png.webp 960w" src="/img/960/gone.webp">
     <img src="https://other.example/_next/image?url=x">`
  )
  assert.deepEqual(verifyWebImages({ root: dir }), {
    pages: 1,
    copies: 3,
    paid: [],
    notMade: ['/img/960/a.png.webp'],
    noOriginal: ['/img/960/gone.webp'],
  })
  write('.next/server/pages/blog/paid.html', '<img src="/_next/image?url=%2Fa.png&amp;w=640">')
  assert.deepEqual(verifyWebImages({ root: dir }).paid, ['blog/paid.html'])
})
