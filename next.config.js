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
  images: {
    remotePatterns: [
      { protocol: 'https', hostname: 'github.com', pathname: '/user-attachments/assets/**' },
    ],
    domains: [
      'quantumcybersolutions.com',
      'www.quantumcybersolutions.com',
      'ericdequevedo.com',
      'www.ericdequevedo.com',
      'dione-murex.vercel.app',
      'introspective.vercel.app',
      'podhub-mu.vercel.app',
      'quantumlearn.vercel.app',
      'www.quantumlearn.vercel.app',
      'freel-one.vercel.app',
      'diamondback.vercel.app',
      'www.diamondback.vercel.app',
      'bmw-services.vercel.app',
      'www.bmw-services.vercel.app',
      'games-gold-nu.vercel.app',
      'www.games-gold-nu.vercel.app',
      'www.sportstips.org',
      'sportstips.org',
      'www.robotric.org',
      'robotric.org',
      'www.rics-notebook.com',
      'rics-notebook.com',
      'rikara.vercel.app',
      'www.rikara.vercel.app',
      'bev.cool',
      'www.bev.cool',
      'leopiolet.com',
      'www.leopiolet.com',
    ],
  },
  async headers() {
    return [
      {
        source: '/(.*)',
        headers: securityHeaders,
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
