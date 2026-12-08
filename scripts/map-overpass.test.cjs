#!/usr/bin/env node
'use strict'
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const vm = require('node:vm')

// Run from the repository root, or pass a repository directory explicitly.
const root = path.resolve(process.argv[2] || process.cwd())
const routes = [
  { file: 'sacred.js', build: 'buildSacredQuery', normalize: 'normalizeSacred' },
  { file: 'sites.js', build: 'buildConstructionQuery', normalize: 'normalizeConstruction' },
  { file: 'fields.js', build: 'buildSportsQuery', normalize: 'normalizeSportsFields' },
].filter((route) => fs.existsSync(path.join(root, 'pages/api/map', route.file)))
assert(
  routes.length > 0,
  'No Overpass map route found; run from the repository root or pass its directory'
)
const scenarios = [
  'success',
  'empty',
  'http-error',
  'remark',
  'malformed',
  'json-error',
  'network-error',
  'fetch-timeout',
  'json-timeout',
]

async function check(route, scenario) {
  const filename = path.join(root, 'pages/api/map', route.file)
  const source = fs
    .readFileSync(filename, 'utf8')
    .replace(/^import\s+[\s\S]*?\s+from\s+['"][^'"]+['"];?\s*$/gm, '')
    .replace('export default async function handler', 'async function handler')
  let timer,
    timerCleared = false,
    request,
    normalized = false,
    jsonStarted = false
  let markJsonStarted
  const bodyStarted = new Promise((resolve) => {
    markJsonStarted = resolve
  })
  const routeModule = { exports: {} }
  const response = {
    headers: {},
    statusCode: null,
    payload: null,
    setHeader(name, value) {
      this.headers[name] = value
      return this
    },
    status(code) {
      this.statusCode = code
      return this
    },
    json(payload) {
      this.payload = payload
      return this
    },
  }
  const waitForAbort = (signal) =>
    new Promise((resolve, reject) => {
      assert.equal(signal.aborted, false, 'request must start before abort')
      signal.addEventListener('abort', () => reject(new Error('aborted')), { once: true })
    })
  const fetch = async (url, options) => {
    request = { url, options }
    assert.equal(url, 'https://overpass.example/api/interpreter')
    assert.equal(options.method, 'POST')
    assert(options.signal instanceof AbortSignal)
    assert.equal(options.body, 'data=' + encodeURIComponent('query for 1,2,3,4'))
    if (scenario === 'fetch-timeout') return waitForAbort(options.signal)
    if (scenario === 'network-error') throw new Error('network offline')
    return {
      ok: scenario !== 'http-error',
      status: scenario === 'http-error' ? 502 : 200,
      async json() {
        jsonStarted = true
        markJsonStarted()
        if (scenario === 'json-timeout') return waitForAbort(options.signal)
        if (scenario === 'json-error') throw new SyntaxError('invalid JSON')
        if (scenario === 'remark')
          return { remark: 'runtime error: Query timed out', elements: [{ id: 1 }] }
        if (scenario === 'malformed') return { message: 'unexpected upstream payload' }
        return { elements: scenario === 'empty' ? [] : [{ id: 1 }] }
      },
    }
  }
  vm.runInNewContext(
    source + '\nmodule.exports = handler',
    {
      module: routeModule,
      fetch,
      AbortController,
      OVERPASS_ENDPOINT: 'https://overpass.example/api/interpreter',
      [route.build]: (bbox) => 'query for ' + bbox,
      [route.normalize]: (json) => {
        normalized = true
        return { points: json.elements }
      },
      setTimeout(callback, delay) {
        assert.equal(delay, 12000)
        assert.equal(timer, undefined)
        timer = callback
        return 42
      },
      clearTimeout(id) {
        assert.equal(id, 42)
        timerCleared = true
      },
    },
    { filename, timeout: 5000 }
  )
  const pending = routeModule.exports({ query: { bbox: '1,2,3,4' } }, response)
  if (scenario === 'fetch-timeout') timer()
  if (scenario === 'json-timeout') {
    await bodyStarted
    assert(jsonStarted, 'deadline must remain armed while reading the response body')
    timer()
  }
  await pending
  assert(request, 'fetch must run')
  assert(timerCleared, 'deadline timer must be cleared on every exit')
  assert.equal(response.statusCode, 200, 'existing fallback contract must remain compatible')
  const success = scenario === 'success' || scenario === 'empty'
  assert.equal(normalized, success, 'only valid successful data may be normalized/cached')
  assert.equal(
    response.headers['Cache-Control'],
    success ? 'public, max-age=60, s-maxage=86400, stale-while-revalidate=604800' : 'no-store'
  )
  assert.equal('error' in response.payload, !success)
  assert.equal(response.payload.points.length, scenario === 'success' ? 1 : 0)
  if (scenario.endsWith('timeout')) {
    assert.equal(request.options.signal.aborted, true)
    assert.equal(response.payload.error, 'overpass request timed out')
  } else {
    assert.equal(request.options.signal.aborted, false)
  }
}

;(async () => {
  let count = 0
  for (const route of routes) {
    for (const scenario of scenarios) {
      await check(route, scenario)
      count += 1
    }
    console.log(
      JSON.stringify({
        repository: path.basename(root),
        route: '/api/map/' + route.file.replace('.js', ''),
        passed: scenarios.length,
        scenarios,
      })
    )
  }
  console.log(JSON.stringify({ passed: count, failed: 0, realTimeWaits: 0 }))
})().catch((error) => {
  console.error(error.stack)
  process.exitCode = 1
})
