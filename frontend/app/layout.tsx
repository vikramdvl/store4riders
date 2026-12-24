import type { Metadata, Viewport } from "next";
import { Inter, Poppins } from "next/font/google";
import "./globals.css";
import { Providers } from "@/lib/providers";
import { NavigationProgress } from "@/components/NavigationProgress";
import { DeferredAnalytics } from "@/components/DeferredAnalytics";
import { DeferredLayoutWidgets } from "@/components/DeferredLayoutWidgets";
import { buildWebSiteSchema, buildOrganizationSchema, DEFAULT_OG_IMAGE, getRobotsMetadata } from "@/core/utils/seo-schema";

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  interactiveWidget: "resizes-content",
};

// Ultra-fast, SEO-friendly zero-layout-shift font optimization
const poppins = Poppins({
  subsets: ["latin"],
  weight: ["500", "600", "700"],
  display: "swap",
  variable: "--font-poppins",
});

const inter = Inter({ 
  subsets: ["latin"], 
  display: "swap", 
  variable: "--font-inter",
});

const siteUrl = process.env.NEXT_PUBLIC_SITE_URL || process.env.NEXT_PUBLIC_APP_URL || "https://www.store4riders.com";
const cdnUrl = (process.env.NEXT_PUBLIC_CDN_URL || "").trim().replace(/\/+$/, "") || undefined;
const envGtmId = process.env.NEXT_PUBLIC_GTM_ID;
const envFbPixelId = process.env.NEXT_PUBLIC_FB_PIXEL_ID;
const envGaMeasurementId = process.env.NEXT_PUBLIC_GA_MEASUREMENT_ID;
const envClarityId = process.env.NEXT_PUBLIC_CLARITY_ID;
const envGoogleSiteVerification = process.env.NEXT_PUBLIC_GOOGLE_SITE_VERIFICATION;

export const metadata: Metadata = {
  metadataBase: new URL(siteUrl),
  title: {
    default: "Store4Riders - Buy Riding Gear Online | Helmet online",
    template: "%s",
  },
  description: "Buy top quality motorcycle accessories, motorcycle boots, Biking gear, riding suits and more. Best helmet brands in India available. Best Riding gear @ India's online riding gear shop.",
  keywords: [
    "Biker helmets",
    "riding jacket",
    "biker gloves",
    "motorcycle helmet",
    "riding boots",
    "bike accessories near me",
  ],
  authors: [{ name: "Store4Riders" }],
  creator: "Store4Riders",
  publisher: "Store4Riders",
  robots: getRobotsMetadata(),
  openGraph: {
    type: "website",
    locale: "en_IN",
    url: siteUrl,
    siteName: "Store4Riders",
    title: "Store4Riders - Buy Riding Gear Online | Helmet online",
    description: "Buy top quality motorcycle accessories, motorcycle boots, Biking gear, riding suits and more. Best helmet brands in India available. Best Riding gear @ India's online riding gear shop.",
    images: [{ url: DEFAULT_OG_IMAGE, alt: "Store4Riders" }],
  },
  twitter: {
    card: "summary_large_image",
    title: "Store4Riders - Buy Riding Gear Online | Helmet online",
    description: "Buy top quality motorcycle accessories, motorcycle boots, Biking gear, riding suits and more. Best helmet brands in India available. Best Riding gear @ India's online riding gear shop.",
    images: [DEFAULT_OG_IMAGE],
  },
  icons: {
    icon: [
      { url: "/favicon.png", type: "image/png" },
      { url: "/favicon.ico", sizes: "any" },
    ],
    shortcut: "/favicon.png",
    apple: "/favicon.png",
  },
};

async function getLayoutPublicSettings() {
  const baseUrl = process.env.API_URL || process.env.NEXT_PUBLIC_API_URL || "http://localhost:4000/api";
  const settingsUrl = baseUrl.includes("/v1") ? `${baseUrl}/settings/public` : `${baseUrl}/v1/settings/public`;
  try {
    const res = await fetch(settingsUrl, {
      next: { revalidate: 300, tags: ["public-settings"] },
      signal: AbortSignal.timeout(4500),
    });
    if (res.ok) {
      const json = await res.json();
      return json?.data || null;
    }
  } catch {
    // Graceful fallback when API server is unavailable during static analysis
  }
  return null;
}

export default async function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const storeSettings = await getLayoutPublicSettings();
  const gtmId = (storeSettings?.gtmId || envGtmId || "").trim() || undefined;
  const gaMeasurementId = (storeSettings?.gaMeasurementId || envGaMeasurementId || "").trim() || undefined;
  const fbPixelId = (storeSettings?.fbPixelId || envFbPixelId || "").trim() || undefined;
  const clarityId = (envClarityId || "").trim() || undefined;
  const googleSiteVerification =
    (storeSettings?.googleSiteVerification || envGoogleSiteVerification || "").trim() || undefined;
  const returnDays =
    typeof storeSettings?.returnWindowDays === "number" ? storeSettings.returnWindowDays : undefined;
  const initialShellSettings = storeSettings
    ? (() => {
        const { policyPages: _omitPolicyPages, ...shellOnly } = storeSettings;
        return shellOnly;
      })()
    : undefined;

  const websiteSchema = {
    "@context": "https://schema.org",
    "@graph": [
      buildWebSiteSchema(siteUrl),
      buildOrganizationSchema({
        siteUrl,
        phone:
          storeSettings?.supportPhone ||
          storeSettings?.whatsappNumber ||
          process.env.NEXT_PUBLIC_STORE_PHONE ||
          "+91 - 7263007788",
        email: storeSettings?.supportEmail || "contact@store4riders.com",
        streetAddress:
          storeSettings?.footer?.contactAddress?.trim() ||
          storeSettings?.storeOriginAddress?.trim() ||
          undefined,
        locality: storeSettings?.storeOriginCity?.trim() || undefined,
        region: storeSettings?.storeOriginState?.trim() || undefined,
        postalCode: storeSettings?.storeOriginPincode?.trim() || undefined,
        returnWindowDays: returnDays,
      }),
    ],
  };

  return (
    <html lang="en" className={`${inter.variable} ${poppins.variable} font-sans`} data-scroll-behavior="smooth" suppressHydrationWarning>
      <head>
        {/* Preconnect & DNS-Prefetch to CDN Media Origin for Zero-Latency Image Delivery */}
        {cdnUrl && (
          <>
            <link rel="preconnect" href={cdnUrl} />
            <link rel="dns-prefetch" href={cdnUrl} />
          </>
        )}
        {googleSiteVerification && (
          <meta name="google-site-verification" content={googleSiteVerification} />
        )}
        <link rel="icon" href="/favicon.png" type="image/png" />
        <link rel="shortcut icon" href="/favicon.ico" />
        <link rel="apple-touch-icon" href="/favicon.png" />
        <link rel="ard" href="/ard.json" type="application/json" />
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{ __html: JSON.stringify(websiteSchema) }}
        />
      </head>
      <body className="antialiased bg-slate-50 text-slate-900 min-h-screen flex flex-col font-sans" suppressHydrationWarning>
        {/* GTM NoScript Fallback */}
        {gtmId && (
          <noscript>
            <iframe
              src={`https://www.googletagmanager.com/ns.html?id=${gtmId}`}
              height="0"
              width="0"
              style={{ display: "none", visibility: "hidden" }}
            />
          </noscript>
        )}
        {/* Facebook Pixel NoScript Fallback */}
        {fbPixelId && (
          <noscript>
            <img
              height="1"
              width="1"
              style={{ display: "none" }}
              src={`https://www.facebook.com/tr?id=${fbPixelId}&ev=PageView&noscript=1`}
              alt=""
            />
          </noscript>
        )}
        <Providers initialShellSettings={initialShellSettings}>
          <DeferredAnalytics
            gtmId={gtmId}
            gaMeasurementId={gaMeasurementId}
            fbPixelId={fbPixelId}
            clarityId={clarityId}
          />
          <NavigationProgress />
          <div className="flex-1 w-full">
            {children}
          </div>
          <DeferredLayoutWidgets />
        </Providers>
      </body>
    </html>
  );
}
