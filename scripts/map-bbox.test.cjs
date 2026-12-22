#!/usr/bin/env node
'use strict'
// The map route takes a box from the address bar. These tests prove that only four numbers ever
// are passed on, in the route and again where an Overpass query is built.
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const test = require('node:test')
const vm = require('node:vm')

const root = path.resolve(__dirname, '..')
const ATTACKS = [
  '1,2,3,4);node(1,2,3,4);out;//',
  '1,2,3,4"];relation["name"~".*"](-90,-180,90,180',
  '1,2,3',
  '1,2,3,4,5',
  'a,b,c,d',
  '1e9,2,3,4',
  ' 1,2,3,4\n);out;',
]
// Four numbers, but not a place on Earth: the query builder falls back for these too.
const OUT_OF_RANGE = ['91,0,92,1', '3,0,1,1']

test('the query builder never lets text into the query', (t) => {
  if (!fs.existsSync(path.join(root, 'lib/map/overpass.js')))
    return t.skip('this site has no Overpass query')
  const source = fs
    .readFileSync(path.join(root, 'lib/map/overpass.js'), 'utf8')
    .replace(/^export /gm, '')
  const names = [...source.matchAll(/^function (build\w+Query)\(/gm)].map((m) => m[1])
  assert(names.length > 0, 'no query builder found')
  const box = { process: { env: {} } }
  vm.runInNewContext(source + `\nthis.api = { boundingBox, ${names.join(', ')} }`, box)
  for (const name of names) {
    const normal = box.api[name]('1.5,-2.25,3,4')
    assert(normal.includes('(1.5,-2.25,3,4)'), 'a valid box is used as given')
    const fallback = box.api[name](undefined)
    for (const attack of [
      ...ATTACKS,
      ...OUT_OF_RANGE,
      ['1,2,3,4'],
      { toString: () => '1,2,3,4);out;' },
      7,
    ]) {
      assert.equal(
        box.api[name](attack),
        fallback,
        `${name} must fall back for ${JSON.stringify(attack)}`
      )
    }
  }
})

test('the route refuses anything but four numbers before it calls another service', async () => {
  const dir = path.join(root, 'pages/api/map')
  for (const file of fs.readdirSync(dir).filter((f) => f.endsWith('.js'))) {
    const source = fs
      .readFileSync(path.join(dir, file), 'utf8')
      .replace(/^import\s+[\s\S]*?\s+from\s+['"][^'"]+['"];?\s*$/gm, '')
      .replace('export default async function handler', 'async function handler')
    if (!source.includes('req.query.bbox')) continue
    for (const attack of ATTACKS) {
      let fetched = false
      const response = {
        headers: {},
        setHeader(name, value) {
          this.headers[name] = value
        },
        status(code) {
          this.statusCode = code
          return this
        },
        json(payload) {
          this.payload = payload
        },
      }
      const mod = { exports: {} }
      vm.runInNewContext(source + '\nmodule.exports = handler', {
        module: mod,
        AbortController,
        setTimeout,
        clearTimeout,
        fetch: async () => {
          fetched = true
          throw new Error('must not be called')
        },
      })
      await mod.exports({ query: { bbox: attack } }, response)
      assert.equal(fetched, false, `${file} called out for ${JSON.stringify(attack)}`)
      assert.equal(response.statusCode, 400)
      assert.equal(response.headers['Cache-Control'], 'no-store')
      assert.equal(response.payload.points.length, 0)
    }
  }
})
