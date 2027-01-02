import { renderToString } from "react-dom/server.edge";
import { viewOf } from "../app/pages";
import { SiteDocument, needsStatus } from "../app/site-document";
import { checkNexusNxsAi } from "../app/lib/service-status";
import { GET as statusResponse } from "../app/api/status/route";
import { GET as securityResponse } from "../app/.well-known/security.txt/route";
import manifest from "../app/manifest";
import robots from "../app/robots";
import sitemap from "../app/sitemap";
import { UPDATES_FEED_PATH, updatesFeed } from "../app/lib/updates-feed";
import { setLanguage } from "../i18n/locale";
import { pickLanguage } from "../i18n/pick";
import type { SiteDocumentData } from "../app/lib/site-metadata";

interface AssetEnv { ASSETS: { fetch(request: Request): Promise<Response> } }
const methodNotAllowed = () => new Response("Method not allowed", { status: 405, headers: { Allow: "GET, HEAD" } });

const dictionaries = new Map<string, Readonly<Record<string, string>>>();

/** Il dizionario di una lingua, letto una volta sola; se manca, la pagina resta nella lingua originale. */
async function dictionaryOf(path: string | undefined, url: URL, env: AssetEnv) {
  if (!path) return null;
  const known = dictionaries.get(path);
  if (known) return known;
  const answer = await env.ASSETS.fetch(new Request(new URL(path, url)));
  if (!answer.ok) return null;
  const words = await answer.json() as Readonly<Record<string, string>>;
  dictionaries.set(path, words);
  return words;
}

/** Per i motori di ricerca: la stessa pagina in ogni lingua. */
const otherLanguages = (url: string) => ["it", ...Object.keys(__NEXUS_SITE_ASSETS__.languages), "x-default"].map((code) => `<xhtml:link rel="alternate" hreflang="${code}" href="${code === "it" ? url : `${url}?lang=${code === "x-default" ? "en" : code}`}"/>`).join("");

async function dispatch(request: Request, env: AssetEnv): Promise<Response> {
  const url = new URL(request.url);
  const path = url.pathname;
  if (request.method !== "GET" && request.method !== "HEAD") return methodNotAllowed();
  if (path !== "/" && path.endsWith("/") && !path.startsWith("/api/")) {
    url.pathname = path.replace(/\/+$/, "");
    return Response.redirect(url, 308);
  }
  if (path === "/pricing") { url.pathname = "/downloads"; return Response.redirect(url, 308); }
  if (path === "/api/status") return statusResponse();
  if (path === "/.well-known/security.txt") return securityResponse();
  if (path === "/manifest.webmanifest") return Response.json(manifest(), { headers: { "Content-Type": "application/manifest+json" } });
  if (path === "/robots.txt") {
    const value = robots();
    return new Response(`User-agent: ${value.rules.userAgent}\nAllow: ${value.rules.allow}\n${value.rules.disallow.map((entry) => `Disallow: ${entry}`).join("\n")}\nSitemap: ${value.sitemap}\nHost: ${value.host}\n`, { headers: { "Content-Type": "text/plain; charset=utf-8" } });
  }
  if (path === "/sitemap.xml") {
    return new Response(`<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">${sitemap().map((entry) => `<url><loc>${entry.url}</loc>${otherLanguages(entry.url)}<changefreq>${entry.changeFrequency}</changefreq><priority>${entry.priority}</priority></url>`).join("")}</urlset>`, { headers: { "Content-Type": "application/xml; charset=utf-8" } });
  }
  if (path === UPDATES_FEED_PATH) {
    // I browser mostrano application/atom+xml come testo grezzo: a loro serve XML generico, che applica feed.css.
    const browser = /text\/html/.test(request.headers.get("accept") ?? "");
    return new Response(updatesFeed(), { headers: { "Content-Type": `${browser ? "application/xml" : "application/atom+xml"}; charset=utf-8`, "Cache-Control": "public, max-age=3600", Vary: "Accept" } });
  }
  const view = viewOf(path);
  if (!view) {
    const assetUrl = new URL(url);
    if (path === "/icon.png") assetUrl.pathname = "/nexus-icon.png";
    if (path === "/apple-icon.png") assetUrl.pathname = "/nexus-icon-full.png";
    const asset = await env.ASSETS.fetch(new Request(assetUrl, request));
    if (asset.status !== 404) return asset;
    if (path.startsWith("/api/") || /\.[^/]+$/.test(path)) return new Response("Not found", { status: 404 });
  }
  const languages = __NEXUS_SITE_ASSETS__.languages;
  const asked = url.searchParams.get("lang");
  const wanted = asked === "it" || (asked && Object.hasOwn(languages, asked)) ? asked : pickLanguage(request.headers.get("accept-language"), Object.keys(languages));
  const dictionary = Object.hasOwn(languages, wanted) ? languages[wanted] : undefined;
  const words = await dictionaryOf(dictionary, url, env);
  const lang = words ? wanted : "it";
  const data: SiteDocumentData = { pathname: path, lang, dictionary: words ? dictionary : undefined, nonce: request.headers.get("x-nexusnxs-csp-nonce") ?? undefined, assets: { script: __NEXUS_SITE_ASSETS__.script, styles: __NEXUS_SITE_ASSETS__.styles, modules: __NEXUS_SITE_ASSETS__.pages[path] ?? __NEXUS_SITE_ASSETS__.common } };
  if (needsStatus(path)) {
    const snapshot = await checkNexusNxsAi();
    data.status = { online: snapshot.online, checkedAt: snapshot.checkedAt.toISOString(), checkedAtLabel: snapshot.checkedAt.toLocaleString(lang, { timeZone: (request as { cf?: { timezone?: string } }).cf?.timezone ?? "Europe/Rome", dateStyle: "medium", timeStyle: "medium" }) };
  }
  let failed = false;
  // Tutto d'un fiato: due visite in lingue diverse non si mescolano mai.
  const render = () => { setLanguage(lang, words); return `<!DOCTYPE html>${renderToString(<SiteDocument data={data} view={view} />)}`; };
  let page: string;
  try { page = render(); }
  catch {
    failed = true;
    data.failed = true;
    try { page = render(); }
    catch { data.globalFailed = true; page = render(); }
  }
  const code = failed ? 500 : view ? 200 : 404;
  return new Response(page, { status: code, headers: { "Content-Type": "text/html; charset=utf-8", "Content-Language": lang, Vary: "Accept-Language", "Cache-Control": "no-store", ...(code !== 200 ? { "X-Robots-Tag": "noindex" } : {}) } });
}

export default {
  async fetch(request: Request, env: AssetEnv, _ctx?: unknown): Promise<Response> {
    void _ctx;
    const response = await dispatch(request, env);
    return request.method === "HEAD" ? new Response(null, response) : response;
  },
};
