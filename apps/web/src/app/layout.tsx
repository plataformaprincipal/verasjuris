import type { Metadata, Viewport } from "next";
import { IBM_Plex_Mono, Source_Sans_3 } from "next/font/google";
import type { ReactNode } from "react";
import { BrandProvider } from "../components/brand";
import { PlatformChrome } from "../components/platform-chrome";
import { SiteProvider } from "../components/site-tracking";
import { hostBrand } from "../lib/brand";
import { getSite } from "../lib/site";
import "@verasjuris/ui/styles.css";

const sans = Source_Sans_3({
  subsets: ["latin"],
  weight: ["400", "600"],
  variable: "--vj-font-sans",
  display: "swap",
});

const mono = IBM_Plex_Mono({
  subsets: ["latin"],
  weight: ["400"],
  variable: "--vj-font-mono",
  display: "swap",
});

const official: Metadata = {
  metadataBase: new URL(process.env.NEXT_PUBLIC_APP_URL ?? "https://www.verasjuris.com"),
  title: { default: "VerasJuris", template: "%s · VerasJuris" },
  description:
    "Plataforma jurídica para organizar processos, clientes, documentos, atendimentos e operações, com automação e inteligência artificial assistida.",
  applicationName: "VerasJuris",
  manifest: "/manifest.webmanifest",
  icons: {
    icon: [
      { url: "/favicon.ico", sizes: "16x16 32x32 48x48" },
      { url: "/favicon.svg", type: "image/svg+xml" },
      { url: "/favicon-96x96.png", sizes: "96x96", type: "image/png" },
    ],
    apple: [{ url: "/apple-touch-icon.png", sizes: "180x180" }],
  },
  openGraph: {
    siteName: "VerasJuris",
    locale: "pt_BR",
    type: "website",
    images: [{ url: "/icon-512.png", width: 512, height: 512, alt: "VerasJuris" }],
  },
};

export async function generateMetadata(): Promise<Metadata> {
  const brand = await hostBrand();
  if (!brand) return official;
  return {
    title: { default: brand.name, template: `%s · ${brand.name}` },
    applicationName: brand.name,
    robots: { index: false, follow: false },
    ...(brand.logoUrl ? { icons: { icon: brand.logoUrl } } : {}),
  };
}

export const viewport: Viewport = {
  themeColor: "#06295B",
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
};

/** Evita falhas de prerender SSG (React dispatcher null) no monorepo Next 16. */
export const dynamic = "force-dynamic";

export default async function RootLayout({ children }: { children: ReactNode }) {
  const brand = await hostBrand();
  // No endereço de um cliente, nem redes nem medição do VerasJuris.
  const site = brand ? null : await getSite();
  return (
    <html lang="pt-BR" suppressHydrationWarning>
      <head>
        {/* O tema escuro entra antes de pintar: sem isto a tela piscaria em branco. */}
        <script
          // biome-ignore lint/security/noDangerouslySetInnerHtml: texto fixo, sem dado de ninguém.
          dangerouslySetInnerHTML={{
            __html:
              'try{var t=JSON.parse(localStorage.getItem("vj.accessibility.preferences")||"{}").colorTheme;if(t)document.documentElement.dataset.theme=t}catch(e){}',
          }}
        />
      </head>
      <body className={`${sans.variable} ${mono.variable}`}>
        <BrandProvider brand={brand} ownHost>
          <div className="vj-stripe" />
          <SiteProvider social={site?.social ?? null} tracking={site?.tracking ?? null}>
            <PlatformChrome>{children}</PlatformChrome>
          </SiteProvider>
        </BrandProvider>
      </body>
    </html>
  );
}
