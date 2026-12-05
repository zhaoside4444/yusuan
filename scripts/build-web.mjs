/**
 * Prépare le dossier `www/` embarqué dans l'APK (Capacitor).
 * Aucune dépendance : copie les fichiers statiques de l'application web.
 */
import { access, cp, mkdir, rm } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const output = join(root, 'www');
const files = ['index.html', 'styles.css', 'app.js', 'manifest.json', 'favicon.svg'];

for (const file of files) {
  try {
    await access(join(root, file));
  } catch {
    console.error(`Fichier manquant : ${file}`);
    process.exit(1);
  }
}

await rm(output, { recursive: true, force: true });
await mkdir(output, { recursive: true });

for (const file of files) {
  await cp(join(root, file), join(output, file));
}

console.log(`Site web préparé dans ${output}`);
