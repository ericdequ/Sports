#!/usr/bin/env node
'use strict'

// Usage: node verify-map-assets.cjs /absolute/repo/path [...more repos]
// Checks the actual headers() result, not an unused CSP string in next.config.js.
// This is a focused configuration/artifact check; it is not a browser/WebGL test.
const fs = require('node:fs')
const path = require('node:path')
const vm = require('node:vm')
const crypto = require('node:crypto')
const { createRequire } = require('node:module')
const assert = require('node:assert/strict')

const VERSION = '4.7.1'
const PUBLIC_PATH = `/vendor/maplibre/${VERSION}`
// Independently pinned from the official archive after registry SHA-512 verification.
const CHECKSUMS = {
  'maplibre-gl-csp.js': '55557346a86db282433469a8ca1ff0b4889bfc2809547c809c780171bd4553cf',
  'maplibre-gl-csp-worker.js': '86f6a52cae3b4dfb7141480ec8ed66a8cd6b763cd16d48a2dd7342d245094f98',
  'maplibre-gl.css': '576b085fdd9487a65a19215328c1e086c07ce5bf6da09b666b3806d3d008dae9',
  'LICENSE.txt': 'ee5fc05a0677eaf69601d2c7db0d9ecd6cc27c3abc1d0733bc9ed34707cf8ef2',
}

function parsePolicy(value) {
  const directives = new Map()
  for (const part of value.split(';')) {
    const [name, ...sources] = part.trim().split(/\s+/)
    if (name && !directives.has(name.toLowerCase())) directives.set(name.toLowerCase(), sources)
  }
  return directives
}

function effectiveDirective(policy, kind) {
  const chain = {
    script: ['script-src-elem', 'script-src', 'default-src'],
    style: ['style-src-elem', 'style-src', 'default-src'],
    worker: ['worker-src', 'child-src', 'script-src', 'default-src'],
  }[kind]
  const name = chain.find((item) => policy.has(item))
  return { name: name || '(unrestricted)', sources: name ? policy.get(name) : null }
}

function assertSelfAllowed(directive, kind) {
  assert(directive.sources, `${kind}: policy has no limiting directive`)
  assert(
    !directive.sources.includes("'strict-dynamic'"),
    `${kind}: needs nonce-aware browser verification`
  )
  assert(
    directive.sources.includes("'self'"),
    `${kind}: same-origin asset is not explicitly allowed`
  )
  assert(
    !directive.sources.some((s) => /unpkg\.com|cdn\.jsdelivr\.net/.test(s)),
    `${kind}: external renderer CDN is still allowed unnecessarily`
  )
}

async function emittedPolicies(repo) {
  const configPath = path.join(repo, 'next.config.js')
  const localRequire = createRequire(configPath)
  const stubbed = []
  const configModule = { exports: {} }
  const configRequire = (id) => {
    try {
      return localRequire(id)
    } catch (error) {
      if (id !== '@next/bundle-analyzer' || error.code !== 'MODULE_NOT_FOUND') throw error
      // The optional analyzer only wraps webpack; it does not alter headers().
      stubbed.push(id)
      return () => (config) => config
    }
  }
  vm.runInNewContext(
    fs.readFileSync(configPath, 'utf8'),
    {
      module: configModule,
      exports: configModule.exports,
      require: configRequire,
      process: { env: { NODE_ENV: 'production', ANALYZE: 'false' } },
      __filename: configPath,
      __dirname: repo,
    },
    { filename: configPath, timeout: 5000 }
  )
  const config = configModule.exports
  assert.equal(typeof config.headers, 'function', 'next.config.js must emit security headers')
  const blocks = await config.headers()
  const applicable = blocks.filter((block) =>
    ['/(.*)', '/:path*', '/map', '/map/:path*'].includes(block.source)
  )
  const policies = applicable.flatMap((block) =>
    block.headers
      .filter((header) => header.key.toLowerCase() === 'content-security-policy')
      .map((header) => header.value)
  )
  assert(policies.length > 0, 'No enforcing CSP header found for /map')
  return { policies, stubbed, blocks }
}

function mapSources(repo) {
  const files = [path.join(repo, 'components/MapExplorer.js')]
  const directory = path.join(repo, 'lib/map')
  if (fs.existsSync(directory)) {
    for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
      if (entry.isFile() && /\.[cm]?[jt]sx?$/.test(entry.name))
        files.push(path.join(directory, entry.name))
    }
  }
  return files.map((file) => fs.readFileSync(file, 'utf8')).join('\n')
}

async function verify(repo) {
  const assetDir = path.join(repo, 'public', PUBLIC_PATH)
  const manifest = JSON.parse(fs.readFileSync(path.join(assetDir, 'manifest.json'), 'utf8'))
  assert.equal(manifest.name, 'maplibre-gl')
  assert.equal(manifest.version, VERSION)
  assert.equal(manifest.license, 'BSD-3-Clause')
  assert.equal(
    manifest.tarballIntegrity,
    'sha512-lgL7XpIwsgICiL82ITplfS7IGwrB1OJIw/pCvprDp2dhmSSEBgmPzYRvwYYYvJGJD7fxUv1Tvpih4nZ6VrLuaA=='
  )
  for (const [name, expected] of Object.entries(CHECKSUMS)) {
    const bytes = fs.readFileSync(path.join(assetDir, name))
    assert.equal(
      crypto.createHash('sha256').update(bytes).digest('hex'),
      expected,
      `${name}: changed upstream bytes`
    )
    const record = manifest.files.find((entry) => entry.path === name)
    assert(record, `${name}: missing provenance entry`)
    assert.equal(record.sha256, expected)
    assert.equal(record.bytes, bytes.byteLength)
  }
  assert(fs.existsSync(path.join(assetDir, 'README.md')), 'Missing vendor provenance/readme')
  // Exercise the real pinned bundle's API without constructing a WebGL map.
  const lib = require(path.join(assetDir, 'maplibre-gl-csp.js'))
  assert.equal(lib.getVersion(), VERSION)
  assert.equal(typeof lib.Map, 'function')
  lib.setWorkerUrl(`${PUBLIC_PATH}/maplibre-gl-csp-worker.js`)
  assert.equal(lib.getWorkerUrl(), `${PUBLIC_PATH}/maplibre-gl-csp-worker.js`)

  const { policies, stubbed, blocks } = await emittedPolicies(repo)
  for (const file of ['maplibre-gl-csp.js', 'maplibre-gl-csp-worker.js', 'maplibre-gl.css']) {
    const rule = blocks.find((block) => block.source === `${PUBLIC_PATH}/${file}`)
    assert(rule, `${file}: missing version-specific browser caching rule`)
    assert.equal(
      rule.headers.find((header) => header.key.toLowerCase() === 'cache-control')?.value,
      'public, max-age=31536000, immutable',
      `${file}: pinned assets must avoid repeated browser downloads and revalidation`
    )
  }
  const effective = policies.map((value) => {
    const policy = parsePolicy(value)
    return Object.fromEntries(
      ['script', 'style', 'worker'].map((kind) => {
        const directive = effectiveDirective(policy, kind)
        assertSelfAllowed(directive, kind)
        return [kind, `${directive.name}: ${directive.sources.join(' ')}`]
      })
    )
  })
  const source = mapSources(repo)
  assert(source.includes('/vendor/maplibre/'), 'Map loader does not reference self-hosted renderer')
  for (const file of Object.keys(CHECKSUMS).filter((name) => name !== 'LICENSE.txt')) {
    assert(source.includes(file), `Map loader does not reference ${file}`)
  }
  assert(/\.setWorkerUrl\s*\(/.test(source), 'Map loader must use the actual v4 setWorkerUrl API')
  assert(
    !/https:\/\/(?:unpkg\.com|cdn\.jsdelivr\.net)[^\s'"`]*maplibre/.test(source),
    'Map loader still references external MapLibre CDN'
  )
  return {
    repository: path.basename(repo),
    passed: true,
    version: VERSION,
    checksumFiles: 4,
    workerApiVerified: true,
    mapSourceWiringChecked: true,
    immutableAssetHeadersVerified: true,
    effectiveDirectives: effective,
    optionalModulesStubbed: stubbed,
    browserRenderingVerified: false,
  }
}

async function main() {
  const repos = process.argv.slice(2).map((repo) => path.resolve(repo))
  assert(repos.length > 0, 'Usage: node verify-map-assets.cjs /path/to/repo [...more repos]')
  let failures = 0
  for (const repo of repos) {
    try {
      console.log(JSON.stringify(await verify(repo)))
    } catch (error) {
      failures += 1
      console.error(
        JSON.stringify({ repository: path.basename(repo), passed: false, error: error.message })
      )
    }
  }
  process.exitCode = failures ? 1 : 0
}

main().catch((error) => {
  console.error(error.stack)
  process.exitCode = 1
})
