import type { ComponentType } from "react";
import type { UptimeTimeline } from "./uptime-history";

type SocialImage = string | { url: string; width?: number; height?: number; alt?: string };
export type Metadata = {
  title?: string;
  description?: string;
  alternates?: { canonical: string };
  robots?: { index: boolean; follow: boolean };
  openGraph?: { title?: string; description?: string; type?: string; url?: string; siteName?: string; locale?: string; images?: SocialImage[] };
  twitter?: { title?: string; description?: string; card?: string; images?: string[] };
};

/** `modules`: i pezzi della sola pagina richiesta, da scaricare insieme all'avvio. */
export type SiteAssets = { script: string; styles: string[]; modules: string[] };
export type StatusSnapshot = { online: boolean; paused?: boolean; latencyMs: number | null; checkedAt: string; checkedAtLabel: string; uptime?: UptimeTimeline | null };
export type SiteDocumentData = { pathname: string; nonce?: string; assets: SiteAssets; status?: StatusSnapshot; failed?: boolean; globalFailed?: boolean };
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type SiteView = { Page: ComponentType<any>; metadata: Metadata };
