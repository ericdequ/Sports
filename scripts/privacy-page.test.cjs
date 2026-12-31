const assert = require('node:assert/strict')
const { readFileSync, readdirSync, statSync } = require('node:fs')
const path = require('node:path')
const test = require('node:test')

const root = path.resolve(__dirname, '..')
const source = (file) => readFileSync(path.join(root, file), 'utf8')

function files(dir, out = []) {
  for (const name of readdirSync(path.join(root, dir))) {
    const rel = path.join(dir, name)
    if (statSync(path.join(root, rel)).isDirectory()) files(rel, out)
    else if (/\.(js|jsx|mjs|css)$/.test(name)) out.push(rel)
  }
  return out
}

test('the privacy page has a cookies section that names who receives information', () => {
  const page = source('pages/privacy.js')
  assert.match(page, /id: 'cookies'/)
  assert.match(page, /<h2 id=\{id\}>/)
  for (const name of ['Vercel', 'giscus', 'GitHub', 'OpenFreeMap']) {
    assert.ok(page.includes(name), `the privacy page does not name ${name}`)
  }
  assert.match(page, /does not use analytics, advertising or tracking pixels/)
})

test('every page links to the privacy page and carries no cookie banner', () => {
  const layout = source('components/LayoutWrapper.js')
  assert.match(layout, /href="\/privacy"/)
  assert.doesNotMatch(layout, /<details|Cookies and browser storage/)
})

test('outside content stays off until the reader presses its button', () => {
  const gate = source('components/ExternalContent.js')
  assert.match(gate, /useState\(false\)/)
  assert.match(gate, /\{on && children\}/)
  assert.doesNotMatch(gate, /IP address|cookies|Keep blocked/)
})

test('what the privacy page says about analytics and fonts stays true', () => {
  assert.match(source('data/siteMetadata.js'), /analytics: \{\}/)
  for (const dir of ['pages', 'components', 'layouts', 'css', 'styles']) {
    let list = []
    try {
      list = files(dir)
    } catch {
      continue
    }
    for (const file of list) {
      assert.doesNotMatch(
        source(file),
        /fonts\.googleapis\.com|fonts\.gstatic\.com/,
        `${file} loads fonts from Google`
      )
    }
  }
})
