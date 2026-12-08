import { lstatSync, readdirSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

// Caracteres que no se admiten en una ruta de configuración: controles y comillas.
// El resto (espacios, &, %, !, ^, acentos, parentesis) es legal y debe funcionar.
const CONTROL_OR_QUOTE = /[\u0000-\u001f"]/;

export function isDevicePath(value) {
  return typeof value === 'string' && /^[\\/]{2}[.?][\\/]/.test(value);
}

// Deteccion puramente lexica: no toca el sistema de archivos.
export function isUncPath(value) {
  if (typeof value !== 'string' || isDevicePath(value)) return false;
  return /^[\\/]{2}[^\\/]+[\\/][^\\/]+/.test(value);
}

export function isAbsoluteDrivePath(value) {
  return typeof value === 'string' && /^[A-Za-z]:[\\/]/.test(value);
}

export function driveLetter(value) {
  const match = /^([A-Za-z]):/.exec(value ?? '');
  return match ? match[1].toUpperCase() : '';
}

// Letras que se pueden enumerar sin riesgo: las del sistema, el perfil y el propio Node.
// Cualquier otra letra puede ser una unidad de red y no se recorre.
export function localDriveLetters(env = process.env) {
  const letters = new Set();
  const add = (value) => {
    const letter = driveLetter(value);
    if (letter) letters.add(letter);
  };
  add(env.SystemDrive);
  add(env.SystemRoot);
  add(env.ProgramData);
  add(env.USERPROFILE);
  add(homedir());
  add(process.execPath);
  add(process.cwd());
  return letters;
}

// Clasificacion lexica. Solo la forma UNC prueba que una ruta es de red:
// las rutas de dispositivo (\\?\ y \\.\) y las letras de unidad son locales,
// existan o no en este momento.
export function classifyRoot(root) {
  if (typeof root !== 'string' || root.trim() === '') {
    return { path: null, kind: 'invalid', reason: 'ruta vacía' };
  }
  const value = root.trim();
  if (CONTROL_OR_QUOTE.test(value)) {
    return { path: value, kind: 'invalid', reason: 'caracteres no admitidos' };
  }
  if (isUncPath(value)) return { path: value, kind: 'remote', reason: 'UNC' };
  if (isDevicePath(value) || isAbsoluteDrivePath(value)) {
    return { path: value, kind: 'local', reason: '' };
  }
  return { path: value, kind: 'invalid', reason: 'ruta no absoluta' };
}

// Recorre solo los componentes de la propia raiz, sin descender por el arbol.
// Una union o vinculo se detecta con lstat y se omite.
export function pathHasLinkComponent(target) {
  const parts = String(target).split(/[\\/]+/).filter(Boolean);
  if (parts.length === 0) return false;
  let current = parts[0].endsWith(':') ? `${parts[0]}\\` : parts[0];
  for (const part of parts.slice(1)) {
    current = join(current, part);
    let stat;
    try {
      stat = lstatSync(current);
    } catch {
      return false;
    }
    if (stat.isSymbolicLink()) return true;
  }
  return false;
}

export function pathKey(value) {
  const normalized = String(value ?? '').replace(/\//g, '\\').toLowerCase();
  return normalized.replace(/\\+$/, '') || normalized;
}

export function mergeItems(groups) {
  const seen = new Set();
  const merged = [];
  for (const group of groups) {
    for (const item of group) {
      const key = pathKey(item.value);
      if (seen.has(key)) continue;
      seen.add(key);
      merged.push(item);
    }
  }
  return merged;
}

export function validateConfig(raw) {
  const warnings = [];
  const roots = [];
  const shortcuts = [];

  if (raw !== undefined && (raw === null || typeof raw !== 'object' || Array.isArray(raw))) {
    warnings.push('La configuración no es un objeto JSON; se ignora.');
    return { roots, shortcuts, warnings };
  }
  const source = raw ?? {};

  if (source.roots !== undefined) {
    if (!Array.isArray(source.roots)) {
      warnings.push('"roots" debe ser una lista; se ignora.');
    } else {
      source.roots.forEach((root, index) => {
        if (typeof root !== 'string' || root.trim() === '') {
          warnings.push(`roots[${index}] no es una ruta válida; se ignora.`);
          return;
        }
        if (CONTROL_OR_QUOTE.test(root)) {
          warnings.push(`roots[${index}] contiene caracteres no admitidos; se ignora.`);
          return;
        }
        roots.push(root.trim());
      });
    }
  }

  if (source.shortcuts !== undefined) {
    if (!Array.isArray(source.shortcuts)) {
      warnings.push('"shortcuts" debe ser una lista; se ignora.');
    } else {
      source.shortcuts.forEach((entry, index) => {
        const name = typeof entry?.name === 'string' ? entry.name.trim() : '';
        const path = typeof entry?.path === 'string' ? entry.path.trim() : '';
        if (!name || !path) {
          warnings.push(`shortcuts[${index}] necesita "name" y "path"; se ignora.`);
          return;
        }
        if (CONTROL_OR_QUOTE.test(path)) {
          warnings.push(`shortcuts[${index}].path contiene caracteres no admitidos; se ignora.`);
          return;
        }
        if (!isUncPath(path) && !isAbsoluteDrivePath(path)) {
          warnings.push(`shortcuts[${index}].path debe ser una ruta absoluta; se ignora.`);
          return;
        }
        shortcuts.push({ name, path });
      });
    }
  }

  return { roots, shortcuts, warnings };
}

// Los ficheros escritos con el Bloc de notas o PowerShell pueden llevar BOM UTF-8.
export function parseJsonText(text) {
  return JSON.parse(String(text).replace(/^\uFEFF/, ''));
}

// Centinela compartido para la entrada «Nuevo repo».
export const NEW_SYMBOL = Symbol.for('repo-oc.new');

// Centinela de la entrada «Rutas…» del menú principal.
export const ROUTES_SYMBOL = Symbol.for('repo-oc.routes');

// Quita las comillas con las que se pega una ruta y la barra final sobrante.
// Una raiz de unidad (C:\) conserva su barra final.
export function normalizePathInput(value) {
  let text = String(value ?? '').trim();
  const quoted =
    (text.startsWith('"') && text.endsWith('"')) || (text.startsWith("'") && text.endsWith("'"));
  if (quoted && text.length >= 2) text = text.slice(1, -1).trim();
  text = text.replace(/\//g, '\\');
  if (/^[A-Za-z]:\\$/.test(text)) return `${text[0]}:\\`;
  return text.replace(/\\+$/, '');
}

// Ultimo segmento util de una ruta, para proponer el nombre de un acceso directo.
export function suggestShortcutName(value) {
  const parts = String(value ?? '').split(/[\\/]+/).filter(Boolean);
  return parts.length > 0 ? parts[parts.length - 1] : '';
}

// Vista plana y ordenada de las rutas: primero las madres, luego los accesos.
export function routeEntries(config = {}) {
  const roots = Array.isArray(config.roots) ? config.roots : [];
  const shortcuts = Array.isArray(config.shortcuts) ? config.shortcuts : [];
  return [
    ...roots.map((path) => ({ kind: 'root', path, name: '' })),
    ...shortcuts.map(({ name, path }) => ({ kind: 'shortcut', path, name })),
  ];
}

export function findRoute(config, path) {
  const key = pathKey(path);
  return routeEntries(config).find((entry) => pathKey(entry.path) === key) ?? null;
}

export function routeItems(config) {
  return routeEntries(config).map((entry) => ({
    label: entry.kind === 'root' ? entry.path : entry.name,
    value: entry,
    detail: entry.kind === 'root' ? 'carpeta madre' : `acceso directo   ${entry.path}`,
    kind: entry.kind,
  }));
}

// Lista numerada de `repo rutas listar`. Los numeros solo sirven para leer:
// ningun comando los acepta como argumento.
export function formatRouteList(config, configPath) {
  const entries = routeEntries(config);
  if (entries.length === 0) {
    return ['No hay rutas guardadas.', '', 'Agrega la primera con: repo rutas agregar <ruta>'];
  }
  const kinds = entries.map((entry) => (entry.kind === 'root' ? 'carpeta madre' : 'acceso directo'));
  const kindWidth = Math.max(...kinds.map((kind) => kind.length));
  const numberWidth = String(entries.length).length + 2;
  const lines = [`Rutas guardadas en ${configPath}:`, ''];
  entries.forEach((entry, index) => {
    const number = `${index + 1}.`.padEnd(numberWidth);
    const kind = kinds[index].padEnd(kindWidth);
    const target = entry.kind === 'root' ? entry.path : `${entry.name} → ${entry.path}`;
    lines.push(`${number}${kind}  ${target}`);
  });
  return lines;
}

// Toda escritura reescribe roots y shortcuts con lo que valida validateConfig,
// conserva las claves desconocidas y respeta el orden existente.
function withNormalizedRoutes(raw, config) {
  const base = raw !== null && typeof raw === 'object' && !Array.isArray(raw) ? { ...raw } : {};
  return {
    ...base,
    roots: [...config.roots],
    shortcuts: config.shortcuts.map((entry) => ({ ...entry })),
  };
}

export function addRoute(raw, config, { kind, path, name = '' }) {
  if (findRoute(config, path)) return { error: 'duplicada' };
  const next = withNormalizedRoutes(raw, config);
  if (kind === 'root') next.roots.push(path);
  else next.shortcuts.push({ name, path });
  return { raw: next };
}

export function renameRoute(raw, config, oldPath, newPath) {
  const entry = findRoute(config, oldPath);
  if (!entry) return { error: 'no-existe' };
  if (pathKey(oldPath) !== pathKey(newPath) && findRoute(config, newPath)) return { error: 'ocupada' };
  const next = withNormalizedRoutes(raw, config);
  if (entry.kind === 'root') {
    next.roots = next.roots.map((value) => (pathKey(value) === pathKey(oldPath) ? newPath : value));
  } else {
    next.shortcuts = next.shortcuts.map((value) =>
      pathKey(value.path) === pathKey(oldPath) ? { ...value, path: newPath } : value,
    );
  }
  return { raw: next, entry };
}

export function removeRoute(raw, config, path) {
  const entry = findRoute(config, path);
  if (!entry) return { error: 'no-existe' };
  const next = withNormalizedRoutes(raw, config);
  if (entry.kind === 'root') next.roots = next.roots.filter((value) => pathKey(value) !== pathKey(path));
  else next.shortcuts = next.shortcuts.filter((value) => pathKey(value.path) !== pathKey(path));
  return { raw: next, entry };
}

export function shortcutItems(shortcuts) {
  return shortcuts.map((entry) => ({
    label: entry.name,
    value: entry.path,
    detail: entry.path,
    kind: 'shortcut',
  }));
}

// Orden del menu: accesos directos, descubrimiento local, catalogo local.
// Ninguna de las tres fuentes consulta la red.
export function buildMenu({ roots, shortcuts, catalog, io }) {
  const warnings = [];
  const local = listLocalRepos(roots, warnings, io);
  const items = mergeItems([shortcutItems(shortcuts), local.items, catalog.items]);
  const madres = roots.map((path) => ({ path, kind: classifyRoot(path).kind }));
  if (madres.length > 0) {
    items.push({ label: '+ Nuevo repo…', value: NEW_SYMBOL, detail: '', kind: 'new' });
  }
  items.push({
    label: 'Rutas…',
    value: ROUTES_SYMBOL,
    detail: 'agregar, renombrar o eliminar rutas',
    kind: 'routes',
  });
  return { items, madres, warnings };
}

export function catalogItems(catalog, roots) {
  const warnings = [];
  const items = [];
  if (catalog === undefined || catalog === null) return { items, warnings, updatedAt: '' };
  if (!Array.isArray(catalog.sources)) {
    warnings.push('El catálogo no tiene el formato esperado; se ignora.');
    return { items, warnings, updatedAt: '' };
  }
  const configured = new Set(roots.map(pathKey));
  let newest = '';
  for (const source of catalog.sources) {
    const root = typeof source?.root === 'string' ? source.root : '';
    if (!root || !configured.has(pathKey(root))) continue;
    if (typeof source.updatedAt === 'string' && source.updatedAt > newest) newest = source.updatedAt;
    if (!Array.isArray(source.entries)) {
      warnings.push(`El catálogo de ${root} no tiene entradas válidas; se omite.`);
      continue;
    }
    for (const entry of source.entries) {
      const name = typeof entry?.name === 'string' ? entry.name.trim() : '';
      const path = typeof entry?.path === 'string' ? entry.path.trim() : '';
      if (!name || !path) continue;
      items.push({ label: name, value: path, detail: path, kind: 'catalog' });
    }
  }
  return { items, warnings, updatedAt: newest };
}

// Sin /S: con una sola pareja de comillas, cmd las retira y ejecuta el lote.
// Node se encarga de entrecomillar el argumento si la ruta lleva espacios.
export function cmdInvocation(helperPath) {
  return {
    file: process.env.ComSpec || 'cmd.exe',
    args: ['/d', '/c', helperPath],
  };
}

// Descubrimiento local. `io` se inyecta para observar cada llamada. Las raices
// cuya letra no es de confianza llegan ya enumeradas en `io.entriesFor`, porque
// el proceso principal no debe tocar una unidad que pueda estar en la red.
export function listLocalRepos(roots, warnings, io) {
  const readdir = io?.readdir ?? readdirSync;
  const hasLink = io?.hasLink ?? pathHasLinkComponent;
  const items = [];
  let listed = 0;
  for (const root of roots) {
    const { kind, reason } = classifyRoot(root);
    if (kind !== 'local') {
      if (kind === 'invalid') warnings.push(`Raíz ignorada (${reason}): ${root}`);
      continue;
    }
    const madre = root.split(/[\\/]/).filter(Boolean).pop();
    const addEntry = (name, path) => {
      items.push({ label: `${madre}/${name}`, value: path, detail: path, kind: 'local' });
    };
    const precomputed = io?.entriesFor?.(root);
    if (precomputed) {
      if (!precomputed.ok) {
        const why = precomputed.error === 'tiempo agotado' ? 'a tiempo' : `(${precomputed.error})`;
        warnings.push(`No se pudo enumerar ${root} ${why}; se omite.`);
        continue;
      }
      listed += 1;
      for (const entry of precomputed.entries) addEntry(entry.name, entry.path);
      continue;
    }
    if (hasLink(root)) {
      warnings.push(`Raíz no enumerada por ser vínculo o unión: ${root}`);
      continue;
    }
    let entries;
    try {
      entries = readdir(root, { withFileTypes: true });
    } catch {
      continue;
    }
    listed += 1;
    for (const entry of entries) {
      if (entry.isDirectory() && !entry.isSymbolicLink()) addEntry(entry.name, join(root, entry.name));
    }
  }
  return { items, listed };
}
