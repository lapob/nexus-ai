import "./base.css";
import "./globals.css";
import "./navigation.css";
import "./experience.css";
import "./narrative.css";
import "./features.css";
import { CspNonceProvider } from "./components/CspNonceContext";
import { ConnectivityPresence } from "./components/ConnectivityPresence";
import { ToTop } from "./components/ToTop";
import { HardNavigationLink } from "./components/HardNavigationLink";
import { SiteHeader } from "./components/SiteChrome";
import { PRIMARY_NAV_ITEMS } from "./lib/site-navigation";
import { EARLY_TAP_SCRIPT } from "./lib/early-tap";
import { language } from "../i18n/locale";

const RIGHT_TO_LEFT = new Set(["ar", "fa", "he", "ur"]);

export const viewport = { themeColor: "#020405", colorScheme: "dark" };

export function generateMetadata() {
  const origin = "https://nexusnxs.com";
  const title = "NexusNXS — L’assistente AI open source";
  const description = "Risponde, crea e fa, sul tuo PC e nel browser. Nella tua lingua.";
  return {
    metadataBase: new URL("https://nexusnxs.com"),
    title,
    description,
    applicationName: "NexusNXS",
    creator: "NexusNXS",
    publisher: "NexusNXS",
    category: "technology",
    alternates: { canonical: `${origin}/` },
    manifest: "/manifest.webmanifest",
    icons: {
      icon: [{ url: "/nexus-icon.png?v=nexusnxs-4", type: "image/png", sizes: "1024x1024" }],
      shortcut: "/nexus-icon.png?v=nexusnxs-4",
      apple: [{ url: "/nexus-icon-full.png?v=nexusnxs-4", sizes: "512x512", type: "image/png" }],
    },
    openGraph: { title, description, type: "website", url: origin, siteName: "NexusNXS", locale: "it_IT", images: [{ url: `${origin}/og.png`, width: 1200, height: 630, alt: title }] },
    twitter: { card: "summary_large_image", title, description, images: [`${origin}/og.png`] },
  };
}

export default function RootLayout({ children, nonce, pathname, head, tail }: Readonly<{
  children: React.ReactNode;
  nonce?: string;
  pathname: string;
  head?: React.ReactNode;
  tail?: React.ReactNode;
}>) {
  return (
    <html lang={language()} dir={RIGHT_TO_LEFT.has(language()) ? "rtl" : undefined}>
      <head>{head}
        <link rel="preload" href="/fonts/geist-latin.woff2" as="font" type="font/woff2" crossOrigin="anonymous" />
        {/* This stylesheet is also consumed by the static offline shell. */}
        <link rel="stylesheet" href="/nexus-operational.css" />
        <noscript>
            <link rel="stylesheet" href="/noscript.css" />
        </noscript>
        <script nonce={nonce} dangerouslySetInnerHTML={{ __html: EARLY_TAP_SCRIPT }} />
        <script nonce={nonce} src="/register-sw.js" defer />
      </head>
      <body>
        <CspNonceProvider nonce={nonce}>
          <a className="skip-link" href="#site-content">Vai al contenuto</a>
          <SiteHeader pathname={pathname} />
          <noscript>
            <nav className="nxs-noscript" aria-label="Navigazione principale senza JavaScript">
              <HardNavigationLink className="nxs-noscript__brand" href="/">NEXUSNXS</HardNavigationLink>
              <div>
                {PRIMARY_NAV_ITEMS.map(({ href, label }) => <HardNavigationLink key={href} href={href}>{label}</HardNavigationLink>)}
                <HardNavigationLink href="/downloads">Download</HardNavigationLink>
              </div>
            </nav>
          </noscript>
          <div id="site-content" tabIndex={-1}>{children}</div>
          <ToTop />
          <ConnectivityPresence />
        </CspNonceProvider>
        {tail}
      </body>
    </html>
  );
}
