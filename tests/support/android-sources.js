/**
 * @module tests/support/android-sources
 * @description Sorgenti dei client Android privati: Control, orologio e la parte in comune (sessione, sicurezza, grafica).
 */
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '../..');
const pack = 'src/main/java/local/nexus/console';
const phoneDir = path.join(root, 'android/NexusConsole/app', pack);
const watchDir = path.join(root, 'android/NexusConsole/wear', pack);
const sharedDir = path.join(root, 'android/shared-console', pack);

const javaIn = (dir) => fs.readdirSync(dir, { recursive: true }).map(String).filter((file) => file.endsWith('.java')).sort()
  .map((file) => fs.readFileSync(path.join(dir, file), 'utf8')).join('\n');

/** Un sorgente di Control, ovunque stia: nell'app del telefono o nella parte condivisa. */
function controlFile(...parts) {
  const own = path.join(phoneDir, ...parts);
  return fs.readFileSync(fs.existsSync(own) ? own : path.join(sharedDir, ...parts), 'utf8');
}
const controlSources = () => `${javaIn(phoneDir)}\n${javaIn(sharedDir)}`;
const watchSources = () => `${javaIn(watchDir)}\n${javaIn(sharedDir)}`;
const watchFile = (...parts) => fs.readFileSync(path.join(watchDir, ...parts), 'utf8');
/** Configurazione Gradle di un client più quella comune (ingressi, firma, varianti). */
const gradleFor = (app) => ['android/NexusConsole/' + app + '/build.gradle', 'android/NexusConsole/client.gradle']
  .map((file) => fs.readFileSync(path.join(root, file), 'utf8')).join('\n');

module.exports = { controlFile, controlSources, gradleFor, phoneDir, sharedDir, watchFile, watchSources };