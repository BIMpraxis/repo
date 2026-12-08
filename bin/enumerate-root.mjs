import { readdirSync } from 'node:fs';
import { join } from 'node:path';
import { pathHasLinkComponent } from './lib.mjs';

// Hijo aislado: enumera una sola carpeta madre y devuelve JSON por stdout.
// Vive aparte para que el proceso principal pueda terminarlo si se bloquea.
// La comprobacion de vinculos va aqui dentro: tambien puede bloquearse.
const root = process.argv[2];

function emit(payload) {
  process.stdout.write(JSON.stringify(payload));
}

if (!root) {
  emit({ ok: false, error: 'sin ruta' });
  process.exit(2);
}

if (pathHasLinkComponent(root)) {
  emit({ ok: false, root, error: 'vínculo o unión' });
  process.exit(3);
}

try {
  const entries = readdirSync(root, { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && !entry.isSymbolicLink())
    .map((entry) => ({ name: entry.name, path: join(root, entry.name) }));
  emit({ ok: true, root, entries });
} catch (error) {
  emit({ ok: false, root, error: error.code || error.message });
  process.exit(1);
}
