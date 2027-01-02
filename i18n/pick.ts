const ALIASES: Readonly<Record<string, string>> = { no: "nb", nn: "nb", iw: "he", in: "id", tl: "fil", bs: "hr", sh: "sr", "zh-tw": "zh-Hant", "zh-hk": "zh-Hant", "zh-mo": "zh-Hant" };

/** La prima lingua chiesta dal dispositivo che sappiamo scrivere; se non ne sappiamo nessuna, l'inglese. Chi non ne chiede legge l'originale. */
export function pickLanguage(accepted: string | null, known: readonly string[]): string {
  const wanted = (accepted ?? "").split(",").map((part) => {
    const [tag, ...rest] = part.trim().split(";");
    const quality = Number(rest.find((item) => item.trim().startsWith("q="))?.trim().slice(2) ?? 1);
    return { tag: tag.toLowerCase(), quality: Number.isFinite(quality) ? quality : 0 };
  }).filter(({ tag, quality }) => /^[a-z]{2,3}(?:-[a-z0-9]{2,8})*$/.test(tag) && quality > 0).sort((a, b) => b.quality - a.quality);
  if (!wanted.length) return "it";
  const codes = new Map(["it", ...known].map((code) => [code.toLowerCase(), code]));
  for (const { tag } of wanted) {
    const parts = tag.split("-");
    for (let size = parts.length; size > 0; size--) {
      const short = parts.slice(0, size).join("-");
      const found = codes.get((ALIASES[short] ?? short).toLowerCase());
      if (found) return found;
    }
  }
  return codes.has("en") ? "en" : "it";
}
