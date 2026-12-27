/**
 * Durante una pubblicazione alcune zone servono già la versione nuova e altre ancora la precedente. I file con
 * l'impronta nel nome (/assets, /ai-assets) di entrambe restano quindi disponibili da entrambe: chi sta navigando non
 * incontra mai un file mancante.
 */
import { cp, mkdir, readdir, rename, rm, stat } from "node:fs/promises";
import { join } from "node:path";

export const HASHED_FOLDERS = ["assets", "ai-assets"];

const exists = (path) => stat(path).then(() => true, () => false);

/** Copia in `to` i file con impronta di `from` che non ha; restituisce i percorsi pubblici aggiunti. */
export async function carryAssets(from, to) {
  const added = [];
  for (const folder of HASHED_FOLDERS) {
    const names = await readdir(join(from, "client", folder)).catch(() => []);
    if (names.length) await mkdir(join(to, "client", folder), { recursive: true });
    for (const name of names) {
      const target = join(to, "client", folder, name);
      if (await exists(target)) continue;
      await cp(join(from, "client", folder, name), target);
      added.push(`/${folder}/${name}`);
    }
  }
  return added.sort();
}

/** Mette da parte la build com'è, senza i file ereditati: alla prossima pubblicazione sarà la versione precedente. */
export async function keepBuild(build, destination) {
  await rm(destination, { recursive: true, force: true });
  await cp(build, destination, { recursive: true, filter: (source) => !/[\\/]\.wrangler$/.test(source) });
}

export async function promoteKept(candidate, live) {
  if (!await exists(candidate)) return;
  await rm(live, { recursive: true, force: true });
  await rename(candidate, live);
}

/** La versione online con in più i file di quella che sta per arrivare; null se non serve o non è stata conservata. */
export async function bridgeBuild(live, next, destination) {
  if (!await exists(join(live, "server", "wrangler.json"))) return null;
  await rm(destination, { recursive: true, force: true });
  await cp(live, destination, { recursive: true });
  const added = await carryAssets(next, destination);
  if (added.length) return added;
  await rm(destination, { recursive: true, force: true });
  return null;
}