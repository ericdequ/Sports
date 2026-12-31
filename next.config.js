const { FOLDER, WIDTHS } = require('./lib/web-images')
const withBundleAnalyzer = require('@next/bundle-analyzer')({
  enabled: process.env.ANALYZE === 'true',
})

// You might need to insert additional domains in script-src if you are using external services
const ContentSecurityPolicy = `
  default-src 'self';
  script-src 'self' 'unsafe-eval' 'unsafe-inline' giscus.app utteranc.es;
  style-src 'self' 'unsafe-inline';
  img-src * blob: data:;
  media-src 'none';
  connect-src *;
  font-src 'self';
  frame-src giscus.app utteranc.es quantumcybersolutions.com; // Added quantumcybersolutions.com here
  frame-ancestors 'self' https://www.robotric.org https://robotric.org;
`

const securityHeaders = [
  {
    key: 'Content-Security-Policy',
    value:
      "default-src 'self'; script-src 'self' 'unsafe-eval' 'unsafe-inline' giscus.app utteranc.es; style-src 'self' 'unsafe-inline'; img-src * blob: data:; media-src 'none'; connect-src *; font-src 'self'; frame-src *; frame-ancestors 'self' https://www.robotric.org https://robotric.org;", // Added frame-src *
  },
  {
    key: 'Referrer-Policy',
    value: 'strict-origin-when-cross-origin',
  },
  // frame-ancestors in the CSP is what modern browsers enforce; it lets robotric.org
  // embed articles (Reading Hub) and refuses every other site. This header is the
  // fallback for old browsers that do not support frame-ancestors.
  {
    key: 'X-Frame-Options',
    value: 'SAMEORIGIN',
  },
  {
    key: 'X-Content-Type-Options',
    value: 'nosniff',
  },
  {
    key: 'X-DNS-Prefetch-Control',
    value: 'on',
  },
  {
    key: 'Strict-Transport-Security',
    value: 'max-age=63072000; includeSubDomains; preload',
  },
  {
    key: 'Permissions-Policy',
    value: 'camera=(), microphone=(), geolocation=(), interest-cohort=()',
  },
]

module.exports = withBundleAnalyzer({
  reactStrictMode: true,
  // Bound concurrent MDX compilation memory on CI and Vercel.
  experimental: { cpus: 2, staticGenerationMaxConcurrency: 1 },
  pageExtensions: ['js', 'jsx', 'md', 'mdx'],
  // Artwork is read only while generating static pages; the CDN serves it afterwards.
  outputFileTracingExcludes: {
    '/**': ['./public/**/*.{png,jpg,jpeg,gif,webp,avif,bmp,tif,tiff,ico}'],
  },
  // Pictures are resized once, at build time, by scripts/web-images.js.
  // The custom loader keeps every page off the host's paid per-view optimizer.
  images: {
    loader: 'custom',
    loaderFile: './lib/web-image-loader.js',
    imageSizes: WIDTHS.slice(0, 1),
    deviceSizes: WIDTHS.slice(1),
  },
  async headers() {
    return [
      {
        source: '/(.*)',
        headers: securityHeaders,
      },
      {
        // Give a replaced picture a new filename: browsers keep these copies for 31 days.
        source: `/${FOLDER}/:path*`,
        headers: [{ key: 'Cache-Control', value: 'public, max-age=2678400' }],
      },
      // These exact upstream bytes are pinned and verified; change the version
      // path when upgrading so browsers can safely reuse them for a year.
      ...['maplibre-gl-csp.js', 'maplibre-gl-csp-worker.js', 'maplibre-gl.css'].map((file) => ({
        source: `/vendor/maplibre/4.7.1/${file}`,
        headers: [{ key: 'Cache-Control', value: 'public, max-age=31536000, immutable' }],
      })),
    ]
  },
  webpack: (config, { dev, isServer }) => {
    config.module.rules.push({
      test: /\.svg$/,
      use: ['@svgr/webpack'],
    })

    if (!dev && !isServer) {
      Object.assign(config.resolve.alias, {
        'react/jsx-runtime': 'preact/compat/jsx-runtime',
        react: 'preact/compat',
        'react-dom/test-utils': 'preact/test-utils',
        'react-dom': 'preact/compat',
      })
    }

    return config
  },
})
