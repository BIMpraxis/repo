#!/usr/bin/env node
import { existsSync, readFileSync, writeFileSync, mkdirSync, rmSync, renameSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { spawn, spawnSync, execFileSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import * as readline from 'node:readline';
import { stripVTControlCharacters } from 'node:util';
import { Writable } from 'node:stream';
import pc from 'picocolors';
import {
  addRoute,
  buildMenu,
  catalogItems,
  classifyRoot,
  cmdInvocation,
  driveLetter,
  formatRouteList,
  isUncPath,
  localDriveLetters,
  NEW_SYMBOL,
  normalizePathInput,
  parseJsonText,
  pathHasLinkComponent,
  pathKey,
  removeRoute,
  renameRoute,
  ROUTES_SYMBOL,
  routeEntries,
  routeItems,
  suggestShortcutName,
  validateConfig,
} from './lib.mjs';

// Port del prompt de referencia (vercel-labs/skills, src/prompts/search-multiselect.ts):
// ventana fija, filtro Search, redibujado in situ, cursor acotado (sin wrap).
// Adaptado a seleccion unica: Intro elige el resaltado, Esc cancela.
const S_STEP_ACTIVE = pc.green('◆');
const S_STEP_CANCEL = pc.red('■');
const S_STEP_SUBMIT = pc.green('◇');
const S_BAR = pc.dim('│');
const MAX_VISIBLE = 12;
const cancelSymbol = Symbol('cancel');

const silentOutput = new Writable({
  write(_chunk, _encoding, callback) {
    callback();
  },
});

function approxStringWidth(plain) {
  let width = 0;
  for (const ch of plain) {
    const code = ch.codePointAt(0);
    if (code === 0) continue;
    const wide =
      (code >= 0x1100 && code <= 0x115f) ||
      (code >= 0x231a && code <= 0x231b) ||
      (code >= 0x2329 && code <= 0x232a) ||
      (code >= 0x23e9 && code <= 0x23ec) ||
      code === 0x23f0 ||
      code === 0x23f3 ||
      (code >= 0x25fd && code <= 0x25fe) ||
      (code >= 0x2614 && code <= 0x2615) ||
      (code >= 0x2648 && code <= 0x2653) ||
      (code >= 0x267f && code <= 0x267f) ||
      (code >= 0x2693 && code <= 0x2693) ||
      (code >= 0x26a1 && code <= 0x26a1) ||
      (code >= 0x26aa && code <= 0x26ab) ||
      (code >= 0x26bd && code <= 0x26be) ||
      (code >= 0x26c4 && code <= 0x26c5) ||
      (code >= 0x26ce && code <= 0x26ce) ||
      (code >= 0x26d4 && code <= 0x26d4) ||
      (code >= 0x26ea && code <= 0x26ea) ||
      (code >= 0x26f2 && code <= 0x26f3) ||
      (code >= 0x26f5 && code <= 0x26f5) ||
      (code >= 0x26fa && code <= 0x26fa) ||
      (code >= 0x26fd && code <= 0x26fd) ||
      (code >= 0x2705 && code <= 0x2705) ||
      (code >= 0x270a && code <= 0x270b) ||
      (code >= 0x2728 && code <= 0x2728) ||
      (code >= 0x274c && code <= 0x274c) ||
      (code >= 0x274e && code <= 0x274e) ||
      (code >= 0x2753 && code <= 0x2755) ||
      (code >= 0x2757 && code <= 0x2757) ||
      (code >= 0x2795 && code <= 0x2797) ||
      (code >= 0x27b0 && code <= 0x27b0) ||
      (code >= 0x27bf && code <= 0x27bf) ||
      (code >= 0x2b1b && code <= 0x2b1c) ||
      (code >= 0x2b50 && code <= 0x2b50) ||
      (code >= 0x2b55 && code <= 0x2b55) ||
      (code >= 0x2e80 && code <= 0xa4cf && code !== 0x303f) ||
      (code >= 0xa960 && code <= 0xa97c) ||
      (code >= 0xac00 && code <= 0xd7a3) ||
      (code >= 0xf900 && code <= 0xfaff) ||
      (code >= 0xfe10 && code <= 0xfe19) ||
      (code >= 0xfe30 && code <= 0xfe6f) ||
      (code >= 0xff00 && code <= 0xff60) ||
      (code >= 0xffe0 && code <= 0xffe6) ||
      (code >= 0x1f000 && code <= 0x1f9ff);
    width += wide ? 2 : 1;
  }
  return width;
}

function visualRowsForLine(line, columns) {
  const plain = stripVTControlCharacters(line);
  const cols = Math.max(1, columns);
  return Math.max(1, Math.ceil(approxStringWidth(plain) / cols));
}

function countVisualRowsForLines(lines, columns) {
  const cols =
    columns !== undefined && columns > 0
      ? columns
      : process.stdout.columns && process.stdout.columns > 0
        ? process.stdout.columns
        : 80;
  return lines.reduce((sum, line) => sum + visualRowsForLine(line, cols), 0);
}

const CONFIG_DIR = join(process.env.USERPROFILE ?? process.env.HOME, '.repo');
const CONFIG_PATH = join(CONFIG_DIR, 'repoconfig.json');
const CATALOG_PATH = join(CONFIG_DIR, 'network-catalog.json');
const HELPER_PATH = join(dirname(fileURLToPath(import.meta.url)), 'launch-unc.cmd');
const TARGET_FILE = process.env.REPO_OC_TARGET || join(tmpdir(), 'repo-oc-target.txt');
const FAILURE_FILE = process.env.REPO_OC_LAUNCH_FAILURE || join(tmpdir(), `repo-oc-launch-${process.pid}.failed`);

// Lee el fichero tal cual para poder reescribirlo conservando lo que no conocemos.
function readConfigFile() {
  if (!existsSync(CONFIG_PATH)) return { raw: {}, present: false };
  try {
    return { raw: parseJsonText(readFileSync(CONFIG_PATH, 'utf8')), present: true };
  } catch (error) {
    console.error(`No se pudo leer ${CONFIG_PATH}: ${error.message}`);
    process.exit(1);
  }
}

// Escritura atomica: nadie ve un fichero a medio escribir.
function writeConfig(raw) {
  mkdirSync(CONFIG_DIR, { recursive: true });
  const tmp = `${CONFIG_PATH}.tmp`;
  writeFileSync(tmp, JSON.stringify(raw, null, 2));
  renameSync(tmp, CONFIG_PATH);
}

function loadConfig({ create = false } = {}) {
  const { raw, present } = readConfigFile();
  if (!present && create) {
    mkdirSync(CONFIG_DIR, { recursive: true });
    writeFileSync(CONFIG_PATH, JSON.stringify({ roots: [], shortcuts: [] }, null, 2));
    console.log(`Creada config ${CONFIG_PATH}`);
  }
  const config = validateConfig(raw);
  for (const warning of config.warnings) console.log(pc.yellow(warning));
  return { raw, config };
}

function loadCatalog(roots) {
  if (!existsSync(CATALOG_PATH)) return { items: [], warnings: [], updatedAt: '' };
  try {
    return catalogItems(parseJsonText(readFileSync(CATALOG_PATH, 'utf8')), roots);
  } catch (error) {
    console.log(pc.yellow(`Catalogo local ilegible (${error.message}); se ignora.`));
    return { items: [], warnings: [], updatedAt: '' };
  }
}

// Con valor por defecto, Intro sin escribir acepta la propuesta anunciada encima.
function promptText(message, { defaultValue = '' } = {}) {
  return new Promise((resolve) => {
    if (defaultValue) console.log(pc.dim(`Pulsa Intro para usar el nombre ${defaultValue}.`));
    const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
    let settled = false;
    const finish = (value) => {
      if (settled) return;
      settled = true;
      rl.close();
      resolve(value);
    };
    rl.on('close', () => finish(cancelSymbol));
    rl.on('SIGINT', () => finish(cancelSymbol));
    rl.question(`${pc.bold(message)} `, (answer) => {
      const text = String(answer ?? '').trim();
      finish(text === '' && defaultValue ? defaultValue : answer);
    });
  });
}

const INVALID_NAME = /[<>:"/\\|?*\u0000-\u001f]/;

async function createRepoFlow(madres) {
  let madre = madres.length === 1 ? madres[0] : null;
  if (!madre) {
    const pick = await searchSelect({
      message: '¿Bajo qué carpeta madre?',
      items: madres.map(({ path, kind }) => ({
        label: path.split(/[\\/]/).filter(Boolean).pop(),
        value: path,
        detail: kind === 'remote' ? `${path}  (red: se comprobara al crear)` : path,
        kind: 'mother',
      })),
    });
    if (pick === cancelSymbol || !pick) return cancelSymbol;
    madre = madres.find((entry) => entry.path === pick) ?? { path: pick, kind: 'local' };
  } else if (madre.kind === 'remote') {
    // Una unica madre remota no se elige sola: crearia una carpeta sin decision expresa.
    const pick = await searchSelect({
      message: 'La unica carpeta madre es remota. ¿Crear ahí?',
      items: [
        { label: 'Sí, crear en la carpeta de red', value: madre.path, detail: madre.path, kind: 'mother' },
        { label: 'Cancelar', value: cancelSymbol, detail: '', kind: 'mother' },
      ],
    });
    if (pick === cancelSymbol || !pick) return cancelSymbol;
  }
  const remote = madre.kind === 'remote';
  for (;;) {
    if (remote) console.log(pc.dim(`Se creará en ${madre.path} (acceso a red).`));
    const answer = await promptText('Nombre del nuevo repo:');
    if (answer === cancelSymbol) return cancelSymbol;
    const name = answer.trim();
    if (!name) {
      console.log(pc.yellow('Nombre vacío, prueba otra vez.'));
      continue;
    }
    if (INVALID_NAME.test(name) || name === '.' || name === '..') {
      console.log(pc.yellow('Nombre no válido en Windows (evita <>:"/\\|?*).'));
      continue;
    }
    const dest = join(madre.path, name);
    try {
      // Sin comprobacion previa: el intento de creacion distingue el caso existente.
      mkdirSync(dest);
    } catch (error) {
      if (error.code === 'EEXIST') {
        console.log(pc.yellow(`Ya existe ${dest}. Prueba otro nombre.`));
        continue;
      }
      console.log(pc.yellow(`No se pudo crear ${dest}: ${error.message}`));
      return cancelSymbol;
    }
    console.log(`Creado ${dest}`);
    return dest;
  }
}

// --- Rutas: menú, alta, renombrado y borrado sobre repoconfig.json ---

const ADD_ROOT = Symbol.for('repo-oc.add-root');
const ADD_SHORTCUT = Symbol.for('repo-oc.add-shortcut');
const ROUTES_EXIT = Symbol.for('repo-oc.routes-exit');
const ROUTE_RENAME = Symbol.for('repo-oc.route-rename');
const ROUTE_DELETE = Symbol.for('repo-oc.route-delete');
const ROUTE_BACK = Symbol.for('repo-oc.route-back');
const MENU_ENUMERATION_TIMEOUT_MS = 1500;

function reloadRoutes(raw) {
  const config = validateConfig(raw);
  for (const warning of config.warnings) console.log(pc.yellow(warning));
  return { raw, config };
}

// Pregunta una ruta hasta que sirve. Devuelve null si se cancela.
async function askPath(message) {
  for (;;) {
    const answer = await promptText(message);
    if (answer === cancelSymbol) return null;
    const path = normalizePathInput(answer);
    const result = classifyRoot(path);
    if (result.kind === 'invalid') {
      console.log(pc.yellow(`Ruta no válida (${result.reason}).`));
      continue;
    }
    return { path, remote: result.kind === 'remote' };
  }
}

function describeEntry(entry) {
  return entry.kind === 'root' ? entry.path : entry.name;
}

function commitAdd(state, entry) {
  const result = addRoute(state.raw, state.config, entry);
  if (result.error === 'duplicada') {
    console.log(pc.yellow('Ya está configurada.'));
    return state;
  }
  writeConfig(result.raw);
  console.log(
    entry.kind === 'root' ? `Agregada ${entry.path}.` : `Agregado ${entry.name} → ${entry.path}.`,
  );
  return reloadRoutes(result.raw);
}

async function addShortcutFromPath(state, path) {
  const suggested = suggestShortcutName(path);
  const answer = await promptText('Nombre que verás en el menú:', { defaultValue: suggested });
  if (answer === cancelSymbol) {
    console.log(pc.dim('Cancelado.'));
    return state;
  }
  const name = String(answer ?? '').trim();
  if (!name) {
    console.log(pc.yellow('El nombre no puede estar vacío.'));
    return state;
  }
  return commitAdd(state, { kind: 'shortcut', path, name });
}

async function addRootFlow(state) {
  const asked = await askPath('Ruta de la carpeta madre:');
  if (!asked) {
    console.log(pc.dim('Cancelado.'));
    return state;
  }
  if (asked.remote) {
    const choice = await searchSelect({
      message: 'Es una ruta de red: como carpeta madre no se enumeraría.',
      items: [
        { label: 'Guardarla como acceso directo', value: 'shortcut', detail: '', kind: 'choice' },
        { label: 'Guardarla como carpeta madre de todos modos', value: 'root', detail: '', kind: 'choice' },
        { label: 'Cancelar', value: 'cancel', detail: '', kind: 'choice' },
      ],
    });
    if (choice === cancelSymbol || choice === 'cancel' || !choice) {
      console.log(pc.dim('Cancelado.'));
      return state;
    }
    if (choice === 'shortcut') return addShortcutFromPath(state, asked.path);
  }
  return commitAdd(state, { kind: 'root', path: asked.path });
}

async function addShortcutFlow(state) {
  const asked = await askPath('Ruta del acceso directo:');
  if (!asked) {
    console.log(pc.dim('Cancelado.'));
    return state;
  }
  return addShortcutFromPath(state, asked.path);
}

async function renameFlow(state, entry) {
  const asked = await askPath(`Ruta nueva para ${entry.path}:`);
  if (!asked) {
    console.log(pc.dim('Cancelado.'));
    return state;
  }
  const result = renameRoute(state.raw, state.config, entry.path, asked.path);
  if (result.error === 'no-existe') {
    console.log(pc.yellow(`No hay ninguna entrada con la ruta ${entry.path}.`));
    return state;
  }
  if (result.error === 'ocupada') {
    console.log(pc.yellow(`${asked.path} ya está en la lista.`));
    return state;
  }
  writeConfig(result.raw);
  console.log(`Renombrada ${entry.path} → ${asked.path}.`);
  return reloadRoutes(result.raw);
}

async function deleteFlow(state, entry) {
  const who = entry.kind === 'root' ? entry.path : `${entry.name} → ${entry.path}`;
  console.log(pc.dim('Solo se quita de la configuración; la carpeta no se toca.'));
  const choice = await searchSelect({
    message: `¿Eliminar ${who}?`,
    items: [
      { label: 'Sí, eliminar', value: 'yes', detail: '', kind: 'choice' },
      { label: 'Cancelar', value: 'no', detail: '', kind: 'choice' },
    ],
  });
  if (choice !== 'yes') {
    console.log(pc.dim('Cancelado.'));
    return state;
  }
  const result = removeRoute(state.raw, state.config, entry.path);
  if (result.error) {
    console.log(pc.yellow(`No hay ninguna entrada con la ruta ${entry.path}.`));
    return state;
  }
  writeConfig(result.raw);
  console.log(`Eliminada ${entry.path}.`);
  return reloadRoutes(result.raw);
}

// `start` permite saltar directamente al alta desde `repo rutas agregar`.
async function routesFlow(state, { start = '' } = {}) {
  let current = state;
  if (start === 'root') current = await addRootFlow(current);
  else if (start === 'shortcut') current = await addShortcutFlow(current);
  for (;;) {
    const items = [
      ...routeItems(current.config),
      { label: '+ Carpeta madre…', value: ADD_ROOT, detail: '', kind: 'action' },
      { label: '+ Acceso directo…', value: ADD_SHORTCUT, detail: '', kind: 'action' },
      { label: 'Salir', value: ROUTES_EXIT, detail: '', kind: 'action' },
    ];
    const chosen = await searchSelect({ message: '¿Qué ruta quieres gestionar?', items });
    if (chosen === ROUTES_EXIT) return current;
    if (chosen === cancelSymbol || !chosen) {
      console.log(pc.dim('Cancelado.'));
      return current;
    }
    if (chosen === ADD_ROOT) {
      current = await addRootFlow(current);
      continue;
    }
    if (chosen === ADD_SHORTCUT) {
      current = await addShortcutFlow(current);
      continue;
    }
    const entry = chosen;
    const action = await searchSelect({
      message: `${describeEntry(entry)}  (${entry.kind === 'root' ? 'carpeta madre' : 'acceso directo'})`,
      items: [
        { label: 'Renombrar ruta', value: ROUTE_RENAME, detail: '', kind: 'action' },
        { label: 'Eliminar', value: ROUTE_DELETE, detail: '', kind: 'action' },
        { label: 'Volver', value: ROUTE_BACK, detail: '', kind: 'action' },
      ],
    });
    if (action === ROUTE_RENAME) current = await renameFlow(current, entry);
    else if (action === ROUTE_DELETE) current = await deleteFlow(current, entry);
  }
}

// Primer arranque sin ninguna ruta: invita a agregar la primera carpeta madre.
async function firstRunFlow(state) {
  console.log(`${S_STEP_ACTIVE}  ${pc.bold('Aún no hay rutas configuradas.')}`);
  console.log(`${S_BAR}  ${pc.dim('Empecemos por una carpeta madre.')}`);
  return addRootFlow(state);
}

async function searchSelect({ message, items, maxVisible = MAX_VISIBLE }) {
  return new Promise((resolve) => {
    const rl = readline.createInterface({
      input: process.stdin,
      output: silentOutput,
      terminal: false,
    });
    if (process.stdin.isTTY) {
      process.stdin.setRawMode(true);
    }
    readline.emitKeypressEvents(process.stdin, rl);

    let query = '';
    let cursor = 0;
    let lastRenderHeight = 0;

    const getFiltered = () => {
      if (!query) return items;
      const q = query.toLowerCase();
      return items.filter((item) => item.label.toLowerCase().includes(q));
    };

    const render = (state = 'active', doneLabel = '') => {
      const lines = [];
      const filtered = getFiltered();
      cursor = Math.max(0, Math.min(cursor, Math.max(0, filtered.length - 1)));
      const icon =
        state === 'active' ? S_STEP_ACTIVE : state === 'cancel' ? S_STEP_CANCEL : S_STEP_SUBMIT;
      lines.push(`${icon}  ${pc.bold(message)}`);

      if (state === 'active') {
        lines.push(`${S_BAR}  ${pc.dim('Buscar:')} ${query}${pc.inverse(' ')}`);
        lines.push(`${S_BAR}  ${pc.dim('↑↓ mover, Intro confirmar')}`);
        lines.push(`${S_BAR}`);
        if (filtered.length === 0) {
          lines.push(`${S_BAR}  ${pc.dim('Sin coincidencias')}`);
        } else {
          const limit = Math.max(1, maxVisible);
          const start = Math.max(0, Math.min(cursor - Math.floor(limit / 2), filtered.length - limit));
          const end = Math.min(filtered.length, start + limit);
          if (start > 0) lines.push(`${S_BAR}  ${pc.dim(`↑ ${start} más`)}`);
          for (let i = start; i < end; i++) {
            const item = filtered[i];
            const isCursor = i === cursor;
            const prefix = isCursor ? pc.cyan('❯') : ' ';
            const label = isCursor ? pc.underline(item.label) : item.label;
            lines.push(`${S_BAR} ${prefix} ${label}`);
            if (isCursor && item.detail && item.detail !== item.label) {
              lines.push(`${S_BAR}    ${pc.dim(item.detail)}`);
            }
          }
          const after = filtered.length - end;
          if (after > 0) lines.push(`${S_BAR}  ${pc.dim(`↓ ${after} más`)}`);
        }
        lines.push(`${pc.dim('└')}`);
      } else if (state === 'submit') {
        lines.push(`${S_BAR}  ${pc.dim(doneLabel)}`);
      } else if (state === 'cancel') {
        lines.push(`${S_BAR}  ${pc.strikethrough(pc.dim('Cancelado'))}`);
      }

      const clearPreviousFrame = lastRenderHeight > 0 ? `\x1b[${lastRenderHeight}A\x1b[J` : '';
      process.stdout.write(clearPreviousFrame + lines.join('\n') + '\n');
      lastRenderHeight = countVisualRowsForLines(lines, process.stdout.columns);
    };

    const cleanup = () => {
      rl.removeListener('close', closeHandler);
      process.stdin.removeListener('keypress', keypressHandler);
      if (process.stdin.isTTY) {
        process.stdin.setRawMode(false);
      }
      rl.close();
    };

    let settled = false;

    const submit = (item) => {
      if (settled || !item) return;
      settled = true;
      render('submit', item.label);
      cleanup();
      resolve(item.value);
    };

    const cancel = () => {
      if (settled) return;
      settled = true;
      render('cancel');
      cleanup();
      resolve(cancelSymbol);
    };

    const closeHandler = () => {
      cancel();
    };

    const keypressHandler = (_str, key) => {
      if (!key) return;
      if (key.name === 'return') {
        submit(getFiltered()[cursor]);
        return;
      }
      if (key.name === 'escape' || (key.ctrl && key.name === 'c')) {
        cancel();
        return;
      }
      if (key.name === 'up') {
        cursor = Math.max(0, cursor - 1);
        render();
        return;
      }
      if (key.name === 'down') {
        cursor = Math.min(getFiltered().length - 1, cursor + 1);
        render();
        return;
      }
      if (key.name === 'backspace') {
        query = query.slice(0, -1);
        cursor = 0;
        render();
        return;
      }
      if (key.sequence && !key.ctrl && !key.meta && key.sequence.length === 1) {
        query += key.sequence;
        cursor = 0;
        render();
      }
    };

    process.stdin.on('keypress', keypressHandler);
    rl.on('close', closeHandler);

    if (process.stdin.readableEnded || process.stdin.destroyed) {
      cancel();
      return;
    }

    render();
  });
}

const HOSTS = ['powershell', 'pwsh'];
const SNIPPET_OPEN = '# >>> repo-oc >>>';
const SNIPPET_CLOSE = '# <<< repo-oc <<<';
const SNIPPET = [
  SNIPPET_OPEN,
  'function repo {',
  '    $cmd = (Get-Command repo.cmd -ErrorAction SilentlyContinue).Source',
  "    if (-not $cmd) { Write-Warning 'repo.cmd no encontrada; ejecuta: npm install -g github:BIMpraxis/repo'; return }",
  '    if ($args.Count -gt 0) { & $cmd @args; return }',
  '    $target = Join-Path $env:TEMP ("repo-oc-target-{0}.txt" -f $PID)',
  '    $env:REPO_OC_TARGET = $target',
  '    Remove-Item -LiteralPath $target -Force -ErrorAction SilentlyContinue',
  '    & $cmd',
  '    $code = $LASTEXITCODE',
  '    $env:REPO_OC_TARGET = $null',
  '    if (Test-Path -LiteralPath $target) {',
  '        $raw = Get-Content -LiteralPath $target -Raw -Encoding UTF8 -ErrorAction SilentlyContinue',
  '        Remove-Item -LiteralPath $target -Force -ErrorAction SilentlyContinue',
  "        $path = if ($raw) { $raw.Trim() } else { '' }",
  '        if ($path) {',
  '            Write-Host ("Abriendo terminal en " + $path)',
  '            try { Set-Location -LiteralPath $path -ErrorAction Stop }',
  '            catch { Write-Warning ("No se pudo cambiar a " + $path + ": " + $_.Exception.Message) }',
  '        }',
  '    }',
  '    $global:LASTEXITCODE = $code',
  '}',
  SNIPPET_CLOSE,
].join('\n');

function resolveProfilePath(host) {
  const script = '[Convert]::ToBase64String([Text.Encoding]::UTF8.GetBytes($PROFILE))';
  const out = execFileSync(host, ['-NoProfile', '-NonInteractive', '-Command', script], { encoding: 'utf8' }).trim();
  return out ? Buffer.from(out, 'base64').toString('utf8') : '';
}

function collectProfiles() {
  const list = [];
  for (const host of HOSTS) {
    try {
      const path = resolveProfilePath(host);
      if (path) list.push({ host, path });
    } catch (error) {
      if (error.code === 'ENOENT') console.log(pc.dim(`Host no disponible: ${host} (se omite)`));
      else console.log(pc.yellow(`No se pudo resolver el perfil de ${host}: ${error.message}`));
    }
  }
  return list;
}

function hasSnippet(text) {
  return text.includes(SNIPPET_OPEN) && text.includes(SNIPPET_CLOSE);
}

function isUpToDate(text) {
  return text.replace(/\r\n/g, '\n').includes(SNIPPET);
}

function removeSnippet(text) {
  const re = new RegExp(`^[ \\t]*${SNIPPET_OPEN}[\\s\\S]*?^[ \\t]*${SNIPPET_CLOSE}[ \\t]*\\r?\\n?`, 'gm');
  return text.replace(re, '');
}

function appendSnippet(content) {
  const crlf = SNIPPET.split('\n').join('\r\n');
  const base = content.replace(/[\s\uFEFF]+$/, '');
  if (base === '') return crlf + '\r\n';
  return base + '\r\n\r\n' + crlf + '\r\n';
}

function shellSetup({ install, uninstall, dryRun }) {
  const profiles = collectProfiles();
  if (profiles.length === 0) {
    console.error('No hay ningun host de PowerShell en el PATH.');
    process.exit(1);
  }
  const mode = uninstall ? 'uninstall' : 'install';
  for (const { host, path } of profiles) {
    const exists = existsSync(path);
    const raw = exists ? readFileSync(path, 'utf8') : '';
    const hadBom = raw.startsWith('\uFEFF');
    const content = hadBom ? raw.slice(1) : raw;
    const present = hasSnippet(content);
    console.log(`${pc.bold(host)} -> ${path}`);
    if (dryRun) {
      const state = !exists
        ? 'no existe (se creara)'
        : present
          ? isUpToDate(content)
            ? 'ya instalado y al dia'
            : 'instalado pero desactualizado (se reemplazara)'
          : 'sin el bloque (se anadira)';
      console.log(`  ${state}`);
      continue;
    }
    if (mode === 'install') {
      if (present && isUpToDate(content)) {
        console.log(`  ${pc.dim(`${host}: ya estaba instalado y al dia`)}`);
        continue;
      }
      mkdirSync(dirname(path), { recursive: true });
      const prefix = hadBom || !exists ? '\uFEFF' : '';
      writeFileSync(path, prefix + appendSnippet(present ? removeSnippet(content) : content));
      // El host va en el mensaje: hay un perfil por cada PowerShell instalado
      // (powershell y pwsh), asi que el mismo estado aparece dos veces a proposito.
      console.log(`  ${pc.green(`${host}: ${present ? 'actualizado' : exists ? 'instalado' : 'creado e instalado'}`)}`);
    } else {
      if (!present) {
        console.log(`  ${pc.dim(exists ? 'sin el bloque: nada que retirar' : 'el perfil no existe todavia')}`);
        continue;
      }
      const rest = removeSnippet(content).replace(/[\s\uFEFF]+$/, '');
      writeFileSync(path, rest === '' ? '' : (hadBom ? '\uFEFF' + rest : rest) + '\r\n');
      console.log(`  ${pc.green('bloque retirado')}`);
    }
  }
  if (dryRun) {
    console.log(`\n${pc.dim('--- bloque que se escribiria ---')}\n${SNIPPET}\n${pc.dim('--- fin (dry-run: no se ha escrito nada) ---')}`);
    return;
  }
  if (mode === 'install') console.log('\nAbre una terminal nueva (o ejecuta . $PROFILE) y escribe repo.');
}

// Cada fuente se enumera en su propio hijo, que puede terminarse si se bloquea.
// Solo un resultado completo y correcto reemplaza la fuente anterior.
function enumerateRoot(root, timeoutMs) {
  const helper = join(dirname(fileURLToPath(import.meta.url)), 'enumerate-root.mjs');
  return new Promise((resolve) => {
    const child = spawn(process.execPath, [helper, root], { stdio: ['ignore', 'pipe', 'pipe'] });
    let out = '';
    let settled = false;
    const finish = (result) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve(result);
    };
    const timer = setTimeout(() => {
      child.kill();
      finish({ ok: false, root, error: 'tiempo agotado' });
    }, timeoutMs);
    child.stdout.setEncoding('utf8');
    child.stdout.on('data', (chunk) => {
      out += chunk;
    });
    child.on('error', (error) => finish({ ok: false, root, error: error.message }));
    child.on('exit', (code) => {
      try {
        const parsed = JSON.parse(out);
        finish(code === 0 && parsed.ok ? { ok: true, root, entries: parsed.entries } : { ok: false, root, error: parsed.error || `codigo ${code}` });
      } catch {
        finish({ ok: false, root, error: `respuesta ilegible (codigo ${code})` });
      }
    });
  });
}

// Las raices cuya letra no es de confianza se enumeran en un hijo con limite de
// tiempo: si la unidad esta en red y caida, el menu no se queda esperando.
async function precomputeRoots(roots) {
  const known = localDriveLetters();
  const pending = roots.filter((root) => {
    if (classifyRoot(root).kind !== 'local') return false;
    const letter = driveLetter(root);
    return !letter || !known.has(letter);
  });
  if (pending.length === 0) return new Map();
  const results = await Promise.all(
    pending.map(async (root) => [pathKey(root), await enumerateRoot(root, MENU_ENUMERATION_TIMEOUT_MS)]),
  );
  return new Map(results);
}

async function refreshCatalog(roots) {
  const remote = roots.filter((root) => classifyRoot(root).kind === 'remote');
  if (remote.length === 0) {
    console.log('No hay raices de red configuradas que actualizar.');
    return 0;
  }
  let previous = { version: 1, sources: [] };
  let previousBroken = false;
  if (existsSync(CATALOG_PATH)) {
    try {
      const parsed = parseJsonText(readFileSync(CATALOG_PATH, 'utf8'));
      if (Array.isArray(parsed.sources)) previous = parsed;
      else previousBroken = true;
    } catch {
      previousBroken = true;
    }
  }
  if (previousBroken) {
    console.log(pc.yellow(`El catalogo ${CATALOG_PATH} no se pudo leer; no se sobrescribira.`));
  }
  const byRoot = new Map(previous.sources.map((source) => [pathKey(source.root), source]));
  let ok = 0;
  let failed = 0;
  for (const root of remote) {
    console.log(`Consultando ${root} ...`);
    const result = await enumerateRoot(root, 15000);
    const key = pathKey(root);
    if (result.ok) {
      byRoot.set(key, {
        root,
        updatedAt: new Date().toISOString(),
        entries: result.entries.map(({ name, path }) => ({ name, path })),
      });
      console.log(pc.green(`  ${result.entries.length} entradas`));
      ok += 1;
    } else {
      const kept = byRoot.has(key) ? 'se conserva el catalogo anterior' : 'sin catalogo anterior';
      console.log(pc.yellow(`  no actualizada (${result.error}): ${kept}`));
      failed += 1;
    }
  }
  if (previousBroken) {
    console.log(pc.yellow(`El catalogo ${CATALOG_PATH} no se pudo leer; no se sobrescribira.`));
    return 1;
  }
  const sources = [...byRoot.values()];
  mkdirSync(CONFIG_DIR, { recursive: true });
  const tmp = `${CATALOG_PATH}.tmp`;
  writeFileSync(tmp, JSON.stringify({ version: 1, sources }, null, 2));
  renameSync(tmp, CATALOG_PATH);
  console.log(`${ok} actualizada(s), ${failed} sin actualizar. Catalogo: ${CATALOG_PATH}`);
  return failed > 0 ? 1 : 0;
}

function parseRoutesArgs(args) {
  const [sub, ...rest] = args;
  const values = [];
  let name;
  let json = false;
  for (let index = 0; index < rest.length; index += 1) {
    const arg = rest[index];
    if (arg === '--nombre') name = rest[++index] ?? '';
    else if (arg.startsWith('--nombre=')) name = arg.slice('--nombre='.length);
    else if (arg === '--json') json = true;
    else values.push(arg);
  }
  return { sub, values, name, json };
}

const ROUTES_USAGE = 'Uso: repo rutas [agregar <ruta> [--nombre <nombre>] | listar [--json]]';

const ROUTES_HELP = [
  `Uso: ${ROUTES_USAGE.slice(5)}`,
  '',
  '  repo rutas                    Abre el menú de rutas.',
  '  repo rutas agregar [ruta]     Agrega una carpeta madre; sin ruta, la pregunta.',
  '  repo rutas agregar --nombre <nombre> <ruta>',
  '                                Agrega un acceso directo.',
  '  repo rutas listar [--json]    Muestra las rutas numeradas.',
  '',
  'Ejemplos:',
  '  repo rutas agregar "C:\\Mi carpeta con espacios\\repos"',
  '  repo rutas agregar --nombre "Scripts AutoCAD" \'\\\\servidor\\recurso\\Scripts AutoCAD\'',
].join('\n');

const HELP = [
  'repo — elige un repositorio y abre OpenCode en él.',
  '',
  'Uso:',
  '  repo                          Abre el menú de repositorios.',
  '  repo rutas                    Abre el menú de rutas.',
  '  repo rutas agregar [ruta]     Agrega una carpeta madre; sin ruta, la pregunta.',
  '  repo rutas agregar --nombre <nombre> <ruta>',
  '                                Agrega un acceso directo.',
  '  repo rutas listar [--json]    Muestra las rutas numeradas.',
  '  repo actualizar               Actualiza la instalación global desde GitHub.',
  '',
  'Opciones:',
  '  --instalar                    Escribe la función repo en el perfil de PowerShell.',
  '  --desinstalar                 Retira esa función del perfil.',
  '  --simular                     Muestra lo que se escribiría, sin escribir nada.',
  '  --actualizar-catalogo         Renueva el catálogo local de carpetas de red.',
  '  --ayuda, --help               Muestra esta ayuda.',
  '',
  'Ejemplos:',
  '  repo rutas agregar "C:\\Mi carpeta con espacios\\repos"',
  '  repo rutas agregar --nombre "Scripts AutoCAD" \'\\\\servidor\\recurso\\Scripts AutoCAD\'',
  '  repo --instalar --simular',
].join('\n');

// --- Actualizar la instalación global desde GitHub ---

const INSTALL_SPEC = 'github:BIMpraxis/repo';

function globalPaths() {
  const root = join(process.env.APPDATA ?? '', 'npm');
  return {
    package: join(root, 'node_modules', 'repo-oc', 'package.json'),
    entry: join(root, 'node_modules', 'repo-oc', 'bin', 'repo.mjs'),
    shim: join(root, 'repo.ps1'),
  };
}

function installedVersion(path) {
  try {
    return JSON.parse(readFileSync(path, 'utf8')).version ?? '';
  } catch {
    return '';
  }
}

// Actualiza solo si ya hay instalación global. Después repone el shim y el perfil.
function updateRepo() {
  if (!process.env.APPDATA) {
    console.error('No se encontró la carpeta de instalación global (APPDATA).');
    return 1;
  }
  const paths = globalPaths();
  const before = installedVersion(paths.package);
  if (!before) {
    console.error('No hay una instalación global de repo en esta máquina.');
    console.error(`Instálala con: npm install -g ${INSTALL_SPEC}`);
    return 1;
  }
  console.log(`Instalada ${before}. Actualizando desde ${INSTALL_SPEC}...`);
  const npm = process.env.REPO_OC_NPM || 'npm';
  const child = spawnSync(npm, ['install', '-g', INSTALL_SPEC], { stdio: 'inherit', shell: true });
  if (child.status !== 0) {
    console.error('La actualización no terminó bien. Si el error es EPERM o EBUSY, ejecútala fuera de repo:');
    console.error(`  npm install -g ${INSTALL_SPEC}`);
    return child.status || 1;
  }
  rmSync(paths.shim, { force: true });
  const after = installedVersion(paths.package);
  console.log(
    after && after !== before ? `Actualizada ${before} → ${after}.` : `Sin cambio de versión: sigue ${before}.`,
  );
  // El bloque del perfil lo reescribe el código nuevo, no el que está en memoria.
  if (existsSync(paths.entry)) {
    const refresh = spawnSync(process.execPath, [paths.entry, '--instalar'], { stdio: 'inherit' });
    if (refresh.status !== 0) console.error('No se pudo refrescar el perfil; ejecuta: repo --instalar');
  }
  return 0;
}

// Alta sin TUI: todo llega por argumentos, asi que no hay ninguna pregunta.
function addFromArguments(state, { kind, path, name }) {
  const clean = normalizePathInput(path);
  if (!clean) {
    console.error('La ruta está vacía.');
    return 1;
  }
  const result = classifyRoot(clean);
  if (result.kind === 'invalid') {
    console.error(`Ruta no válida (${result.reason}).`);
    return 1;
  }
  if (isUncPath(clean) && kind === 'root') {
    console.error('Es una ruta de red: como carpeta madre no se enumeraría.');
    console.error(`Para guardarla como acceso directo: repo rutas agregar --nombre "<nombre>" "${clean}"`);
    return 1;
  }
  const entry =
    kind === 'root'
      ? { kind: 'root', path: clean }
      : { kind: 'shortcut', path: clean, name: (name || suggestShortcutName(clean)).trim() };
  const added = addRoute(state.raw, state.config, entry);
  if (added.error === 'duplicada') {
    console.log('Ya está configurada.');
    return 0;
  }
  writeConfig(added.raw);
  console.log(
    entry.kind === 'root' ? `Agregada ${entry.path}.` : `Agregado ${entry.name} → ${entry.path}.`,
  );
  return 0;
}

async function routesCommand(args) {
  if (args.includes('--ayuda') || args.includes('--help')) {
    console.log(ROUTES_HELP);
    return 0;
  }
  const { sub, values, name, json } = parseRoutesArgs(args);

  if (!sub) {
    if (!process.stdin.isTTY) {
      console.error('repo necesita una terminal interactiva.');
      return 1;
    }
    await routesFlow(loadConfig({ create: true }));
    return 0;
  }

  if (sub === 'listar') {
    if (values.length > 0) {
      console.error('Uso: repo rutas listar [--json]');
      return 1;
    }
    const { raw, present } = readConfigFile();
    if (json) {
      console.log(JSON.stringify(present ? raw : { roots: [], shortcuts: [] }, null, 2));
      return 0;
    }
    const config = validateConfig(present ? raw : {});
    for (const warning of config.warnings) console.log(pc.yellow(warning));
    for (const line of formatRouteList(config, CONFIG_PATH)) console.log(line);
    return 0;
  }

  if (sub === 'agregar') {
    if (values.length > 1) {
      console.error(ROUTES_USAGE);
      return 1;
    }
    const kind = name === undefined ? 'root' : 'shortcut';
    const state = loadConfig({ create: true });
    if (!values[0]) {
      if (!process.stdin.isTTY) {
        console.error(ROUTES_USAGE);
        return 1;
      }
      await routesFlow(state, { start: kind });
      return 0;
    }
    return addFromArguments(state, { kind, path: values[0], name });
  }

  console.error(ROUTES_USAGE);
  return 1;
}

const argv = process.argv.slice(2);

if (argv[0] === 'rutas') process.exit(await routesCommand(argv.slice(1)));
if (argv[0] === 'actualizar') process.exit(updateRepo());
if (argv.includes('--ayuda') || argv.includes('--help')) {
  console.log(HELP);
  process.exit(0);
}

if (argv.includes('--actualizar-catalogo')) {
  const { config } = loadConfig();
  process.exit(await refreshCatalog(config.roots));
}

if (argv.includes('--instalar') || argv.includes('--desinstalar') || argv.includes('--simular')) {
  if (argv.includes('--instalar') && argv.includes('--desinstalar')) {
    console.error('Usa --instalar o --desinstalar, no los dos a la vez.');
    process.exit(1);
  }
  shellSetup({
    install: argv.includes('--instalar') || argv.includes('--simular'),
    uninstall: argv.includes('--desinstalar'),
    dryRun: argv.includes('--simular'),
  });
  process.exit(0);
}

if (!process.stdin.isTTY) {
  console.error('repo necesita una terminal interactiva.');
  process.exit(1);
}

let state = loadConfig({ create: true });
let target = null;

for (;;) {
  if (routeEntries(state.config).length === 0) {
    const next = await firstRunFlow(state);
    if (routeEntries(next.config).length === 0) {
      console.log('Sin rutas configuradas. Agrega una con: repo rutas agregar <ruta>');
      process.exit(1);
    }
    state = next;
    continue;
  }

  const precomputed = await precomputeRoots(state.config.roots);
  const catalog = loadCatalog(state.config.roots);
  const menu = buildMenu({
    roots: state.config.roots,
    shortcuts: state.config.shortcuts,
    catalog,
    io: {
      hasLink: pathHasLinkComponent,
      entriesFor: (root) => precomputed.get(pathKey(root)),
    },
  });
  for (const warning of catalog.warnings) console.log(pc.yellow(warning));
  for (const warning of menu.warnings) console.log(pc.yellow(warning));
  if (catalog.updatedAt) {
    const when = catalog.updatedAt.slice(0, 16).replace('T', ' ');
    console.log(pc.dim(`Catalogo de red guardado el ${when}; su disponibilidad no se ha comprobado.`));
  }

  const chosen = await searchSelect({ message: '¿A qué repo quieres ir?', items: menu.items });
  if (chosen === cancelSymbol || !chosen) process.exit(0);
  if (chosen === ROUTES_SYMBOL) {
    state = await routesFlow(state);
    continue;
  }
  if (chosen === NEW_SYMBOL) {
    target = await createRepoFlow(menu.madres);
    if (target === cancelSymbol) process.exit(0);
    break;
  }
  target = chosen;
  break;
}

// La rama local conserva el comportamiento de siempre: shell con el repo como cwd.
// La rama UNC nunca entrega la ruta remota como cwd: un ayudante CMD hace pushd
// desde una carpeta local, ejecuta OpenCode y libera la asignacion con popd.
function launch(target) {
  const remote = isUncPath(target);
  console.log(`Abriendo opencode en ${target}...`);
  if (remote) console.log(pc.dim('Ruta de red: se prepara una unidad temporal mientras dure la sesion.'));
  return new Promise((resolve) => {
    let settled = false;
    const finish = (code) => {
      if (settled) return;
      settled = true;
      resolve(code);
    };

    if (!remote) {
      const child = spawn('opencode --auto', { stdio: 'inherit', shell: true, cwd: target });
      child.on('error', (error) => {
        console.error(`No se pudo lanzar opencode: ${error.message}`);
        // Sin apertura no debe quedar una seleccion que mueva la terminal.
        rmSync(TARGET_FILE, { force: true });
        finish(1);
      });
      child.on('spawn', () => writeFileSync(TARGET_FILE, target));
      child.on('exit', (code, signal) => finish(code ?? (signal ? 1 : 0)));
      return;
    }

    rmSync(FAILURE_FILE, { force: true });
    const invocation = cmdInvocation(HELPER_PATH);
    const child = spawn(invocation.file, invocation.args, {
      stdio: 'inherit',
      cwd: dirname(process.execPath),
      env: {
        ...process.env,
        REPO_OC_LAUNCH_TARGET: target,
        REPO_OC_LAUNCH_FAILURE: FAILURE_FILE,
        REPO_OC_TARGET: TARGET_FILE,
      },
    });
    child.on('error', (error) => {
      console.error(`No se pudo preparar el lanzamiento: ${error.message}`);
      finish(1);
    });
    child.on('exit', (code, signal) => {
      const prepared = !existsSync(FAILURE_FILE);
      rmSync(FAILURE_FILE, { force: true });
      if (!prepared) {
        console.error(`No se abrió OpenCode: falló la preparación de ${target}.`);
        finish(code || 1);
        return;
      }
      if (signal) {
        console.error(`OpenCode terminó por la señal ${signal}.`);
        finish(1);
        return;
      }
      // El perfil solo debe cambiar de carpeta si OpenCode llego a abrirse.
      writeFileSync(TARGET_FILE, target);
      finish(code ?? 0);
    });
  });
}

const exitCode = await launch(target);
process.exit(exitCode);
