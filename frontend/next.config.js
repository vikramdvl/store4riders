/** @type {import('next').NextConfig} */
const nextConfig = {
  distDir: process.env.NEXT_DIST_DIR || '.next',
  reactStrictMode: false,  // Disable double-render in dev — makes everything 2x faster
  poweredByHeader: false,  // Do not reveal X-Powered-By: Next.js header
  productionBrowserSourceMaps: false, // Never expose readable TypeScript/JSX source maps in production
  // Always render complete <head> OpenGraph / product:* / canonical metadata before </head>
  // for every client (prevents Next.js streaming metadata into RSC body scripts for generic Mozilla/5.0,
  // Meta/Instagram app WebView, affiliate validator, and link-preview fetchers).
  htmlLimitedBots: /.*/,
  async redirects() {
    return [
      {
        source: '/exchange',
        destination: '/returns',
        permanent: true,
      },
      {
        source: '/shipping-policy',
        destination: '/shipping-policies-store4riders',
        permanent: true,
      },
      {
        source: '/terms-and-conditions',
        destination: '/store4riders-conditions-of-use-and-sale',
        permanent: true,
      },
      {
        source: '/customer-service',
        destination: '/support',
        permanent: true,
      },
      {
        source: '/customer/account/login',
        destination: '/login',
        permanent: true,
      },
      {
        source: '/customer/account/create',
        destination: '/register',
        permanent: true,
      },
      {
        source: '/customer/account',
        destination: '/account',
        permanent: true,
      },
      {
        source: '/sales/order/history',
        destination: '/account/orders',
        permanent: true,
      },
      {
        source: '/checkout/cart',
        destination: '/cart',
        permanent: true,
      },
      {
        source: '/blog',
        destination: '/guides',
        permanent: true,
      },
      {
        source: '/blog/:slug*',
        destination: '/guides/:slug*',
        permanent: true,
      },
      {
        source: '/products/ls2-ff320-stream-ii',
        destination: '/products?category=ls2-ff320-stream-ii-daily-rider-range',
        permanent: true,
      },
      {
        source: '/products/ls2-ff800-storm-ii',
        destination: '/motorcycle-helmets/ls2-ff800-storm-ii-helmets-touring-range',
        permanent: true,
      },
      // Redirect legacy /products/:slug URLs at the HTTP layer (before loading.tsx streaming)
      // so crawlers receive a clean permanent redirect instead of HTML without canonical metadata.
      // Must stay strictly after the specific /products/ls2-... overrides above.
      {
        source: '/products/:slug',
        destination: '/:slug',
        permanent: true,
      },
      {
        source: '/pub/media/:path*',
        destination: '/motorcycle-accessories-online',
        permanent: true,
      },
      {
        source: '/brands/store4riders',
        destination: '/brands',
        permanent: true,
      },
    ];
  },
  async headers() {
    return [
      {
        source: '/icons/:path*',
        headers: [
          {
            key: 'Cache-Control',
            value: 'public, max-age=31536000, immutable',
          },
        ],
      },
      {
        source: '/(images|brands|uploads)/:path*',
        headers: [
          {
            key: 'Cache-Control',
            value: 'public, max-age=31536000, immutable',
          },
        ],
      },
      {
        source: '/:path*',
        headers: [
          {
            key: 'X-Content-Type-Options',
            value: 'nosniff',
          },
          {
            key: 'X-Frame-Options',
            value: 'DENY',
          },
          {
            key: 'X-XSS-Protection',
            value: '1; mode=block',
          },
          {
            key: 'Referrer-Policy',
            value: 'strict-origin-when-cross-origin',
          },
          {
            key: 'Permissions-Policy',
            value: 'camera=(), microphone=(), geolocation=()',
          },
          ...(process.env.NODE_ENV === 'production'
            ? [
                {
                  key: 'Strict-Transport-Security',
                  value: 'max-age=31536000; includeSubDomains',
                },
              ]
            : []),
          {
            key: 'Content-Security-Policy',
            value: [
              "default-src 'self'",
              "script-src 'self' 'unsafe-inline' https://www.googletagmanager.com https://*.googletagmanager.com https://tagmanager.google.com https://www.google-analytics.com https://*.google-analytics.com https://*.doubleclick.net https://*.g.doubleclick.net https://stats.g.doubleclick.net https://googleads.g.doubleclick.net https://www.googleadservices.com https://*.googleadservices.com https://*.googlesyndication.com https://www.google.com https://*.google.com https://*.google.co.in https://connect.facebook.net https://*.facebook.net https://www.facebook.com https://www.clarity.ms https://*.clarity.ms https://checkout.razorpay.com https://*.payu.in https://*.payu.com https://*.ccavenue.com https://*.snapmint.com",
              "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com https://tagmanager.google.com https://www.googletagmanager.com",
              "img-src 'self' data: blob: https:",
              `media-src 'self' data: blob: https:${process.env.NODE_ENV === 'production' ? '' : ' http://localhost:4000'}`,
              "font-src 'self' data: https://fonts.gstatic.com",
              "connect-src 'self' https://api.store4riders.com https://*.store4riders.com https://store4rider-official-backend.vercel.app http://localhost:4000 https://*.amazonaws.com https://*.on.aws https://*.cloud.run https://d2zuvpvc0pfkya.cloudfront.net https://*.google-analytics.com https://www.google-analytics.com https://*.analytics.google.com https://analytics.google.com https://*.googletagmanager.com https://www.googletagmanager.com https://tagmanager.google.com https://tagassistant.google.com https://*.doubleclick.net https://*.g.doubleclick.net https://stats.g.doubleclick.net https://googleads.g.doubleclick.net https://www.googleadservices.com https://*.googleadservices.com https://*.googlesyndication.com https://www.google.com https://*.google.com https://www.google.co.in https://*.google.co.in https://www.facebook.com https://*.facebook.com https://connect.facebook.net https://www.clarity.ms https://*.clarity.ms https://c.bing.com https://*.payu.in https://*.payu.com https://*.ccavenue.com https://*.snapmint.com",
              "frame-src 'self' https://www.youtube.com https://www.youtube-nocookie.com https://player.vimeo.com https://www.googletagmanager.com https://*.googletagmanager.com https://tagmanager.google.com https://www.facebook.com https://*.doubleclick.net https://*.g.doubleclick.net https://td.doubleclick.net https://bid.g.doubleclick.net https://www.google.com https://*.google.com https://www.googleadservices.com https://*.googlesyndication.com https://*.payu.in https://*.payu.com https://*.ccavenue.com https://*.snapmint.com",
              "form-action 'self' https://www.facebook.com https://*.payu.in https://*.payu.com https://*.ccavenue.com https://*.snapmint.com",
              "base-uri 'self'",
              "object-src 'none'",
              "frame-ancestors 'none'",
            ].join('; '),
          },
        ],
      },
      {
        source: '/checkout/:path*',
        headers: [
          {
            key: 'Cache-Control',
            value: 'no-store, no-cache, must-revalidate, private',
          },
        ],
      },
    ];
  },
  images: {
    unoptimized: true,
    dangerouslyAllowSVG: true,
    contentDispositionType: 'attachment',
    contentSecurityPolicy: "default-src 'self'; script-src 'none'; sandbox;",
    formats: ['image/avif', 'image/webp'],
    minimumCacheTTL: 60 * 60 * 24 * 30,  // Cache optimized images for 30 days
    qualities: [75, 95],
    deviceSizes: [640, 750, 1080, 1200, 1440, 1920, 2560],   // Preserve crisp full-bleed hero resolutions
    imageSizes: [128, 256, 384],
    remotePatterns: [
      {
        protocol: 'https',
        hostname: '**.cdninstagram.com',
      },
      {
        protocol: 'https',
        hostname: '**.fbcdn.net',
      },
      {
        protocol: 'https',
        hostname: '*.s3.*.amazonaws.com',
      },
      {
        protocol: 'https',
        hostname: '**',
      },
      {
        protocol: 'http',
        hostname: '**',
      },
    ],
  },
  experimental: {
    optimizePackageImports: ['lucide-react', '@heroicons/react'],
    staleTimes: {
      dynamic: 120,
      static: 300,
    },
  },
};

export default nextConfig;
