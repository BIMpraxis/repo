import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import {
  addRoute,
  buildMenu,
  catalogItems,
  classifyRoot,
  cmdInvocation,
  findRoute,
  formatRouteList,
  isUncPath,
  listLocalRepos,
  mergeItems,
  NEW_SYMBOL,
  normalizePathInput,
  parseJsonText,
  pathKey,
  removeRoute,
  renameRoute,
  ROUTES_SYMBOL,
  routeEntries,
  suggestShortcutName,
  validateConfig,
} from '../bin/lib.mjs';

const UNC = '\\\\atsantiago\\INDUSTRIAL_VARIOS\\VARIOS\\Biblioteca Industrial\\Programas\\SCRIPTS';
const SCRIPTS = `${UNC}\\Scripts AutoCAD`;
const LOCAL = new Set(['C']);

// Regresion: la rama por defecto (sin io inyectado) es la que usa repo de verdad.
// Antes del arreglo lanzaba ReferenceError: readdirSync is not defined.
test('buildMenu sin io inyectado usa el sistema de archivos real', () => {
  const dir = mkdtempSync(join(tmpdir(), 'repo-oc-real-'));
  try {
    mkdirSync(join(dir, 'proyecto-uno'));
    const menu = buildMenu({ roots: [dir], shortcuts: [], catalog: { items: [] } });
    assert.ok(menu.items.some((item) => item.label.endsWith('/proyecto-uno')));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('una UNC se reconoce sin tocar el sistema de archivos', () => {
  assert.equal(isUncPath(SCRIPTS), true);
  assert.equal(classifyRoot(SCRIPTS, LOCAL).kind, 'remote');
  assert.equal(classifyRoot(SCRIPTS, LOCAL).reason, 'UNC');
});

test('solo la forma UNC prueba que una ruta es de red', () => {
  assert.equal(isUncPath('\\\\?\\C:\\_repos'), false);
  assert.equal(classifyRoot('\\\\?\\C:\\_repos').kind, 'local');
  assert.equal(isUncPath('\\\\.\\pipe\\x'), false);
  assert.equal(classifyRoot(UNC).kind, 'remote');
  assert.equal(classifyRoot(UNC).reason, 'UNC');
});

test('toda letra de unidad es local, exista o no en este momento', () => {
  assert.equal(classifyRoot('Z:\\_repos').kind, 'local');
  assert.equal(classifyRoot('R:\\repos-bimpraxis').kind, 'local');
  assert.equal(classifyRoot('C:\\_repos').kind, 'local');
});

test('las rutas relativas y vacias se rechazan como invalidas', () => {
  assert.equal(classifyRoot('_repos\\x').kind, 'invalid');
  assert.equal(classifyRoot('   ').kind, 'invalid');
  assert.equal(classifyRoot(null).kind, 'invalid');
});

test('se conserva roots y se anaden accesos directos', () => {
  const config = validateConfig({
    roots: ['C:\\_repos', UNC],
    shortcuts: [{ name: 'Scripts AutoCAD', path: SCRIPTS }],
  });
  assert.deepEqual(config.roots, ['C:\\_repos', UNC]);
  assert.deepEqual(config.shortcuts, [{ name: 'Scripts AutoCAD', path: SCRIPTS }]);
  assert.deepEqual(config.warnings, []);
});

test('una configuracion solo con accesses directos es valida', () => {
  const config = validateConfig({ shortcuts: [{ name: 'Scripts AutoCAD', path: SCRIPTS }] });
  assert.deepEqual(config.roots, []);
  assert.equal(config.shortcuts.length, 1);
});

test('la configuracion sin roots ni shortcuts no revienta', () => {
  assert.deepEqual(validateConfig({}).roots, []);
  assert.deepEqual(validateConfig(undefined).shortcuts, []);
});

test('las entradas invalidas se descartan con aviso y sin abortar', () => {
  const config = validateConfig({
    roots: [7, 'C:\\_repos'],
    shortcuts: [{ name: 'x' }, { name: 'y', path: 'relativa' }, { name: 'z', path: SCRIPTS }],
  });
  assert.deepEqual(config.roots, ['C:\\_repos']);
  assert.equal(config.shortcuts.length, 1);
  assert.ok(config.warnings.length >= 2);
});

test('una comilla en la ruta de un acceso directo se rechaza', () => {
  const config = validateConfig({ shortcuts: [{ name: 'malo', path: 'C:\\a"b' }] });
  assert.equal(config.shortcuts.length, 0);
  assert.equal(config.warnings.length, 1);
});

test('la clave de ruta ignora mayusculas, separadores y barra final', () => {
  assert.equal(pathKey('C:/_repos/Repo/'), pathKey('c:\\_repos\\repo'));
  assert.equal(pathKey('C:\\_repos\\Repo\\'), pathKey('C:\\_repos\\repo'));
});

test('los duplicados se resuelven por precedencia: acceso, local, catalogo', () => {
  const merged = mergeItems([
    [{ label: 'Scripts AutoCAD', value: SCRIPTS }],
    [{ label: 'SCRIPTS/Scripts AutoCAD', value: SCRIPTS }],
    [{ label: 'catalogo', value: SCRIPTS }],
  ]);
  assert.equal(merged.length, 1);
  assert.equal(merged[0].label, 'Scripts AutoCAD');
});

test('dos rutas distintas con el mismo nombre se conservan', () => {
  const merged = mergeItems([
    [{ label: 'igual', value: 'C:\\a' }],
    [{ label: 'igual', value: 'C:\\b' }],
  ]);
  assert.equal(merged.length, 2);
});

test('el catalogo solo aporta fuentes configuradas', () => {
  const catalog = {
    version: 1,
    sources: [
      { root: UNC, updatedAt: '2026-11-01T10:00:00.000Z', entries: [{ name: 'A', path: `${UNC}\\A` }] },
      { root: '\\\\otro\\recurso', updatedAt: '2026-11-02T10:00:00.000Z', entries: [{ name: 'B', path: '\\\\otro\\recurso\\B' }] },
    ],
  };
  const result = catalogItems(catalog, [UNC]);
  assert.equal(result.items.length, 1);
  assert.equal(result.items[0].label, 'A');
  assert.equal(result.updatedAt, '2026-11-01T10:00:00.000Z');
});

test('un catalogo ausente o corrupto no rompe el menu', () => {
  assert.deepEqual(catalogItems(undefined, [UNC]).items, []);
  assert.deepEqual(catalogItems({ sources: 'x' }, [UNC]).items, []);
  assert.ok(catalogItems({ sources: 'x' }, [UNC]).warnings.length === 1);
});

test('un catalogo vacio legitimo se distingue de uno ilegible', () => {
  const empty = catalogItems({ version: 1, sources: [{ root: UNC, updatedAt: '2026-11-01T00:00:00.000Z', entries: [] }] }, [UNC]);
  assert.deepEqual(empty.items, []);
  assert.equal(empty.warnings.length, 0);
  assert.equal(empty.updatedAt, '2026-11-01T00:00:00.000Z');
});

test('construir el menu no llama al sistema de archivos de una raiz remota', () => {
  const warnings = [];
  const calls = [];
  const io = {
    localDrives: new Set(['C']),
    hasLink: () => false,
    stat: () => {
      throw new Error('no debe usarse');
    },
    readdir: (path) => {
      calls.push(path);
      return [{ name: 'repo', isDirectory: () => true, isSymbolicLink: () => false }];
    },
  };
  const result = listLocalRepos(['C:\\_repos', UNC, SCRIPTS], warnings, io);
  assert.deepEqual(calls, ['C:\\_repos']);
  assert.equal(result.items.length, 1);
  assert.equal(result.listed, 1);
});

test('una raiz remota caida no impide listar las locales', () => {
  const warnings = [];
  const io = {
    localDrives: new Set(['C']),
    hasLink: () => false,
    stat: () => ({}),
    readdir: () => [{ name: 'uno', isDirectory: () => true, isSymbolicLink: () => false }],
  };
  const result = listLocalRepos(['\\\\servidor-caido\\x', 'C:\\_repos'], warnings, io);
  assert.equal(result.items.length, 1);
  assert.deepEqual(warnings, []);
});

test('una raiz local que lanza al enumerar se omite sin abortar', () => {
  const warnings = [];
  const io = {
    localDrives: new Set(['C']),
    hasLink: () => false,
    stat: () => ({}),
    readdir: (path) => {
      if (path === 'C:\\rota') throw new Error('EIO');
      return [{ name: 'ok', isDirectory: () => true, isSymbolicLink: () => false }];
    },
  };
  const result = listLocalRepos(['C:\\rota', 'C:\\_repos'], warnings, io);
  assert.equal(result.items.length, 1);
});

test('una raiz que es vinculo no se enumera', () => {
  const warnings = [];
  let read = 0;
  const io = {
    localDrives: new Set(['C']),
    hasLink: (path) => path === 'C:\\enlace',
    stat: () => ({}),
    readdir: () => {
      read += 1;
      return [];
    },
  };
  listLocalRepos(['C:\\enlace', 'C:\\_repos'], warnings, io);
  assert.equal(read, 1);
  assert.ok(warnings.some((w) => w.includes('vínculo')));
});

test('el menu combina acceso, local y catalogo sin consultar la red', () => {
  const calls = [];
  const io = {
    localDrives: new Set(['C']),
    hasLink: () => false,
    stat: () => ({}),
    readdir: (path) => {
      calls.push(path);
      return [{ name: 'uno', isDirectory: () => true, isSymbolicLink: () => false }];
    },
  };
  const menu = buildMenu({
    roots: ['C:\\_repos', UNC],
    shortcuts: [{ name: 'Scripts AutoCAD', path: SCRIPTS }],
    catalog: { items: [] },
    io,
  });
  assert.deepEqual(calls, ['C:\\_repos']);
  assert.deepEqual(menu.items.map((i) => i.label), ['Scripts AutoCAD', '_repos/uno', '+ Nuevo repo…', 'Rutas…']);
  assert.equal(menu.items[0].value, SCRIPTS);
  assert.equal(menu.items.at(-2).value, NEW_SYMBOL);
  assert.equal(menu.items.at(-1).value, ROUTES_SYMBOL);
});

test('el menu funciona sin catalogo y solo con accesos directos', () => {
  const io = {
    localDrives: new Set(['C']),
    hasLink: () => false,
    stat: () => ({}),
    readdir: () => [],
  };
  const menu = buildMenu({ roots: [], shortcuts: [{ name: 'Scripts AutoCAD', path: SCRIPTS }], catalog: { items: [] }, io });
  assert.deepEqual(menu.items.map((i) => i.label), ['Scripts AutoCAD', 'Rutas…']);
  assert.deepEqual(menu.madres, []);
});

test('dibujar «Nuevo repo» no enumera ninguna madre', () => {
  const calls = [];
  const io = {
    localDrives: new Set(['C']),
    hasLink: () => false,
    stat: () => ({}),
    readdir: (path) => {
      calls.push(path);
      return [];
    },
  };
  const menu = buildMenu({ roots: [UNC], shortcuts: [], catalog: { items: [] }, io });
  assert.deepEqual(calls, []);
  assert.equal(menu.madres.length, 1);
  assert.equal(menu.madres[0].kind, 'remote');
  assert.equal(menu.items.at(-2).value, NEW_SYMBOL);
});

test('un catalogo con BOM de Bloc de notas se lee igual', () => {
  const text = '\uFEFF{"version":1,"sources":[{"root":"' + UNC.replace(/\\/g, '\\\\') + '","updatedAt":"2026-11-01T10:00:00.000Z","entries":[{"name":"A","path":"x"}]}]}';
  const parsed = parseJsonText(text);
  assert.equal(catalogItems(parsed, [UNC]).items.length, 1);
});

test('parseJsonText rechaza un texto que no es JSON', () => {
  assert.throws(() => parseJsonText('no json'));
});

test('leer un catalogo roto no equivale a un catalogo vacio', () => {
  const broken = catalogItems(JSON.parse('{"version":1}'), [UNC]);
  assert.equal(broken.items.length, 0);
  assert.equal(broken.warnings.length, 1);
  const legit = catalogItems({ version: 1, sources: [] }, [UNC]);
  assert.equal(legit.warnings.length, 0);
});

test('la invocacion de cmd no contiene la ruta remota ni un cwd remoto', () => {  const invocation = cmdInvocation('C:\\_repos\\repo\\bin\\launch-unc.cmd');
  assert.match(invocation.args.join(' '), /launch-unc\.cmd/);
  assert.doesNotMatch(invocation.args.join(' '), /atsantiago|\\\\/);
  assert.equal(invocation.args.includes('/s'), false);
});

const helper = join(process.cwd(), 'bin', 'launch-unc.cmd');

function runHelper({ target, cwd, stubDir, stubCode = '0' }) {
  const env = { ...process.env, REPO_OC_LAUNCH_TARGET: target, REPO_OC_LAUNCH_FAILURE: join(cwd, 'failed.txt') };
  // Windows llama Path a la variable; si coexisten Path y PATH, gana Path y el
  // stub no se encuentra. Se deja una sola clave, con el nombre que ya exista.
  const pathKeyName = Object.keys(env).find((key) => key.toLowerCase() === 'path') ?? 'PATH';
  const pathValue = env[pathKeyName] ?? '';
  for (const key of Object.keys(env)) {
    if (key.toLowerCase() === 'path') delete env[key];
  }
  env[pathKeyName] = `${stubDir};${pathValue}`;
  if (stubCode !== null) {
    writeFileSync(join(stubDir, 'opencode.cmd'), `@echo off\r\necho STUB-CWD="%CD%"\r\nexit /b ${stubCode}\r\n`);
  }
  const result = spawnSync(process.env.ComSpec || 'cmd.exe', ['/d', '/c', helper], { cwd, env, encoding: 'latin1' });
  const marker = join(cwd, 'failed.txt');
  const failed = existsSync(marker) ? readFileSync(marker, 'utf8').trim() : '';
  return { status: result.status, stdout: result.stdout ?? '', failed };
}

function withLab(fn) {
  const dir = mkdtempSync(join(tmpdir(), 'repo-oc-test-'));
  const stubDir = join(dir, 'bin');
  mkdirSync(stubDir);
  try {
    return fn({ dir, stubDir });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

test('el ayudante abre la ruta elegida y propaga el codigo', () => {
  withLab(({ dir, stubDir }) => {
    const target = join(dir, 'raiz & rara', 'repo uno');
    mkdirSync(target, { recursive: true });
    const result = runHelper({ target, cwd: dir, stubDir, stubCode: '42' });
    assert.equal(result.status, 42);
    assert.match(result.stdout, /repo uno/);
    assert.equal(result.failed, '');
  });
});

test('el ayudante conserva espacios, parentesis, % y !', () => {
  withLab(({ dir, stubDir }) => {
    const target = join(dir, 'rara(1) %TEMP% !x! ^caret');
    mkdirSync(target, { recursive: true });
    const result = runHelper({ target, cwd: dir, stubDir, stubCode: '0' });
    assert.equal(result.status, 0);
    assert.match(result.stdout, /%TEMP% !x! \^caret/);
  });
});

test('si falla pushd no se ejecuta opencode y queda la marca', () => {
  withLab(({ dir, stubDir }) => {
    const result = runHelper({ target: join(dir, 'NO-EXISTE'), cwd: dir, stubDir, stubCode: '0' });
    assert.equal(result.status, 70);
    assert.equal(result.failed, 'failed');
    assert.doesNotMatch(result.stdout, /STUB-CWD/);
  });
});

test('un codigo de opencode distinto de cero no se confunde con fallo de preparacion', () => {
  withLab(({ dir, stubDir }) => {
    const target = join(dir, 'repo');
    mkdirSync(target);
    const result = runHelper({ target, cwd: dir, stubDir, stubCode: '3' });
    assert.equal(result.status, 3);
    assert.equal(result.failed, '');
  });
});

test('normalizePathInput limpia comillas y barras finales sin romper C:\\', () => {
  assert.equal(normalizePathInput('  "C:\\_repos\\"  '), 'C:\\_repos');
  assert.equal(normalizePathInput("'D:/_pros/'"), 'D:\\_pros');
  assert.equal(normalizePathInput('C:\\'), 'C:\\');
  assert.equal(normalizePathInput('C:/'), 'C:\\');
  assert.equal(normalizePathInput('\\\\servidor\\recurso\\'), '\\\\servidor\\recurso');
});

test('suggestShortcutName toma el ultimo segmento', () => {
  assert.equal(suggestShortcutName(SCRIPTS), 'Scripts AutoCAD');
  assert.equal(suggestShortcutName('C:\\_repos\\'), '_repos');
});

test('routeEntries lista primero las madres y despues los accesos', () => {
  const entries = routeEntries({ roots: ['C:\\_repos'], shortcuts: [{ name: 'X', path: SCRIPTS }] });
  assert.deepEqual(entries.map((entry) => entry.kind), ['root', 'shortcut']);
  assert.equal(entries[1].name, 'X');
});

test('findRoute compara sin distinguir mayusculas ni barra final', () => {
  const config = validateConfig({ roots: ['C:\\_repos'] });
  assert.equal(findRoute(config, 'c:/_repos/').kind, 'root');
  assert.equal(findRoute(config, 'C:\\otra'), null);
});

test('formatRouteList numera con 1. y alinea la columna del tipo', () => {
  const config = validateConfig({ roots: ['C:\\_repos'], shortcuts: [{ name: 'Scripts AutoCAD', path: SCRIPTS }] });
  const lines = formatRouteList(config, 'X:\\repoconfig.json');
  assert.equal(lines[0], 'Rutas guardadas en X:\\repoconfig.json:');
  assert.deepEqual(lines.slice(2), [
    '1. carpeta madre   C:\\_repos',
    `2. acceso directo  Scripts AutoCAD → ${SCRIPTS}`,
  ]);
});

test('formatRouteList explica el alta cuando no hay rutas', () => {
  const lines = formatRouteList(validateConfig({}), 'C:\\repoconfig.json');
  assert.deepEqual(lines, ['No hay rutas guardadas.', '', 'Agrega la primera con: repo rutas agregar <ruta>']);
});

test('addRoute agrega al final y conserva claves desconocidas', () => {
  const raw = { roots: ['C:\\_repos'], shortcuts: [], version: 2 };
  const config = validateConfig(raw);
  const result = addRoute(raw, config, { kind: 'root', path: 'D:\\_pros' });
  assert.deepEqual(result.raw.roots, ['C:\\_repos', 'D:\\_pros']);
  assert.deepEqual(result.raw.shortcuts, []);
  assert.equal(result.raw.version, 2);
});

test('addRoute rechaza un duplicado aunque cambie el tipo', () => {
  const raw = { roots: ['C:\\_repos'], shortcuts: [] };
  const config = validateConfig(raw);
  assert.equal(addRoute(raw, config, { kind: 'shortcut', path: 'c:/_repos/', name: 'x' }).error, 'duplicada');
});

test('renameRoute cambia la ruta y conserva el nombre del acceso', () => {
  const raw = { roots: ['C:\\_repos'], shortcuts: [{ name: 'Scripts AutoCAD', path: SCRIPTS }] };
  const config = validateConfig(raw);
  const result = renameRoute(raw, config, SCRIPTS, '\\\\otro\\recurso\\Scripts');
  assert.equal(result.raw.shortcuts[0].name, 'Scripts AutoCAD');
  assert.equal(result.raw.shortcuts[0].path, '\\\\otro\\recurso\\Scripts');
});

test('renameRoute informa de ruta inexistente y de ruta ocupada', () => {
  const raw = { roots: ['C:\\_repos', 'D:\\_pros'] };
  const config = validateConfig(raw);
  assert.equal(renameRoute(raw, config, 'C:\\nada', 'C:\\otra').error, 'no-existe');
  assert.equal(renameRoute(raw, config, 'C:\\_repos', 'd:/_pros/').error, 'ocupada');
});

test('removeRoute quita solo la entrada pedida', () => {
  const raw = { roots: ['C:\\_repos', 'D:\\_pros'], shortcuts: [{ name: 'X', path: SCRIPTS }] };
  const config = validateConfig(raw);
  const result = removeRoute(raw, config, 'd:/_pros/');
  assert.deepEqual(result.raw.roots, ['C:\\_repos']);
  assert.equal(result.raw.shortcuts.length, 1);
});

test('una raiz preenumerada no toca el sistema de archivos del proceso principal', () => {
  const warnings = [];
  let calls = 0;
  const io = {
    hasLink: () => {
      calls += 1;
      return false;
    },
    readdir: () => {
      calls += 1;
      return [];
    },
    entriesFor: () => ({
      ok: true,
      root: 'R:\\repos',
      entries: [{ name: 'uno', path: 'R:\\repos\\uno' }],
    }),
  };
  const result = listLocalRepos(['R:\\repos'], warnings, io);
  assert.deepEqual(result.items.map((item) => item.label), ['repos/uno']);
  assert.equal(result.items[0].value, 'R:\\repos\\uno');
  assert.equal(calls, 0);
  assert.deepEqual(warnings, []);
});

test('una raiz preenumerada que falla se omite con aviso, sin abortar', () => {
  const warnings = [];
  const io = {
    hasLink: () => false,
    readdir: () => {
      throw new Error('no debe usarse');
    },
    entriesFor: () => ({ ok: false, root: 'R:\\repos', error: 'tiempo agotado' }),
  };
  const result = listLocalRepos(['R:\\repos', 'C:\\_repos'], warnings, io);
  assert.equal(result.items.length, 0);
  assert.match(warnings[0], /a tiempo/);
});
