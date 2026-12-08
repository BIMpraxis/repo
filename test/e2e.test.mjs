import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

// Arranca el punto de entrada real (bin/repo.mjs) con una TTY simulada.
// Guarda contra fallos de arranque que las pruebas unitarias no ven: la rama
// por defecto se ejecuta tal cual, sin dobles inyectados.
function runMenu({ roots, shortcuts = [], timeoutMs = 10000 }) {
  const dir = mkdtempSync(join(tmpdir(), 'repo-oc-e2e-'));
  const home = join(dir, 'home');
  mkdirSync(join(home, '.repo'), { recursive: true });
  writeFileSync(join(home, '.repo', 'repoconfig.json'), JSON.stringify({ roots, shortcuts }));

  // Solo se materializan raices locales; una ruta de red nunca se toca.
  for (const root of roots) {
    if (!/^[\\/]{2}/.test(root)) mkdirSync(join(root, 'repo-de-prueba'), { recursive: true });
  }

  // La TUI escribe en stdout: se redirige a fichero y luego se lee.
  const out = join(dir, 'salida.txt');
  const harness = join(dir, 'harness.mjs');
  writeFileSync(
    harness,
    [
      "import { appendFileSync } from 'node:fs';",
      'process.stdout.write = (chunk) => appendFileSync(process.env.REPO_E2E_OUT, String(chunk));',
      'process.stdout.columns = 100;',
      'process.stdin.isTTY = true;',
      'process.stdin.setRawMode = () => {};',
      'setTimeout(() => process.stdin.emit("keypress", "\\u0003", { name: "c", ctrl: true }), 600);',
      `await import(${JSON.stringify(`file:///${join(process.cwd(), 'bin', 'repo.mjs').replace(/\\/g, '/')}`)});`,
    ].join('\n'),
  );

  return new Promise((resolve) => {
    const child = spawn(process.execPath, [harness], {
      env: { ...process.env, USERPROFILE: home, REPO_E2E_OUT: out },
      stdio: ['pipe', 'pipe', 'pipe'],
    });
    let stderr = '';
    child.stderr.on('data', (chunk) => {
      stderr += chunk;
    });
    const timer = setTimeout(() => child.kill(), timeoutMs);
    child.on('exit', (status) => {
      clearTimeout(timer);
      let stdout = '';
      try {
        stdout = readFileSync(out, 'utf8');
      } catch {
        stdout = '';
      }
      rmSync(dir, { recursive: true, force: true });
      resolve({ status, stdout, stderr, all: `${stdout}${stderr}` });
    });
  });
}

test('el punto de entrada arranca, dibuja el menu y cancela sin reventar', async () => {
  const root = join(tmpdir(), `repo-oc-root-${process.pid}-a`);
  try {
    const result = await runMenu({ roots: [root] });
    assert.doesNotMatch(result.all, /ReferenceError|is not defined|ERR_MODULE_NOT_FOUND/);
    assert.match(result.stdout, /repo-de-prueba/);
    assert.match(result.stdout, /Nuevo repo/);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('el arranque no consulta raices de red y muestra el acceso directo', async () => {
  const root = join(tmpdir(), `repo-oc-root-${process.pid}-b`);
  const UNC = '\\\\servidor-inexistente\\recurso\\madre';
  try {
    const result = await runMenu({
      roots: [root, UNC],
      shortcuts: [{ name: 'Scripts AutoCAD', path: `${UNC}\\Scripts AutoCAD` }],
    });
    assert.doesNotMatch(result.all, /ReferenceError|is not defined/);
    assert.match(result.stdout, /Scripts AutoCAD/);
    assert.match(result.stdout, /repo-de-prueba/);
    assert.doesNotMatch(result.all, /EACCES|EBUSY|ECONNREFUSED/);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

// Comandos de `repo rutas` sin TUI: se ejecutan con argumentos y no preguntan.
function runCli(args, { roots = [], shortcuts = [] } = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'repo-oc-cli-'));
  const home = join(dir, 'home');
  mkdirSync(join(home, '.repo'), { recursive: true });
  const configPath = join(home, '.repo', 'repoconfig.json');
  if (roots.length > 0 || shortcuts.length > 0) {
    writeFileSync(configPath, JSON.stringify({ roots, shortcuts }));
  }
  const result = spawnSync(process.execPath, [join(process.cwd(), 'bin', 'repo.mjs'), ...args], {
    env: { ...process.env, USERPROFILE: home, HOME: home },
    encoding: 'utf8',
  });
  let saved = null;
  if (existsSync(configPath)) saved = JSON.parse(readFileSync(configPath, 'utf8'));
  const out = { status: result.status, stdout: result.stdout ?? '', stderr: result.stderr ?? '', saved };
  rmSync(dir, { recursive: true, force: true });
  return out;
}

test('repo rutas listar numera y distingue madres de accesos', () => {
  const result = runCli(['rutas', 'listar'], {
    roots: ['C:\\_repos'],
    shortcuts: [{ name: 'Scripts AutoCAD', path: '\\\\servidor\\recurso\\Scripts AutoCAD' }],
  });
  assert.equal(result.status, 0);
  assert.match(result.stdout, /1\. carpeta madre +C:\\_repos/);
  assert.match(result.stdout, /2\. acceso directo +Scripts AutoCAD → /);
});

test('repo rutas listar sin configuracion no crea el fichero', () => {
  const result = runCli(['rutas', 'listar']);
  assert.equal(result.status, 0);
  assert.match(result.stdout, /No hay rutas guardadas\./);
  assert.equal(result.saved, null);
});

test('repo rutas listar --json imprime la configuracion guardada', () => {
  const result = runCli(['rutas', 'listar', '--json'], { roots: ['C:\\_repos'] });
  assert.equal(result.status, 0);
  assert.deepEqual(JSON.parse(result.stdout), { roots: ['C:\\_repos'], shortcuts: [] });
});

test('repo rutas agregar <ruta> guarda una carpeta madre', () => {
  const result = runCli(['rutas', 'agregar', 'C:\\_repos']);
  assert.equal(result.status, 0);
  assert.match(result.stdout, /Agregada C:\\_repos\./);
  assert.deepEqual(result.saved, { roots: ['C:\\_repos'], shortcuts: [] });
});

test('repo rutas agregar es idempotente con un duplicado', () => {
  const result = runCli(['rutas', 'agregar', 'c:/_repos/'], { roots: ['C:\\_repos'] });
  assert.equal(result.status, 0);
  assert.match(result.stdout, /Ya está configurada\./);
  assert.deepEqual(result.saved.roots, ['C:\\_repos']);
});

test('repo rutas agregar --nombre guarda un acceso directo', () => {
  const path = '\\\\servidor\\recurso\\Scripts AutoCAD';
  const result = runCli(['rutas', 'agregar', '--nombre', 'Scripts AutoCAD', path]);
  assert.equal(result.status, 0);
  assert.deepEqual(result.saved.shortcuts, [{ name: 'Scripts AutoCAD', path }]);
});

test('una ruta de red sin --nombre se rechaza y sugiere --nombre', () => {
  const result = runCli(['rutas', 'agregar', '\\\\servidor\\recurso\\Scripts AutoCAD']);
  assert.equal(result.status, 1);
  assert.match(result.stderr, /no se enumeraría/);
  assert.match(result.stderr, /--nombre/);
  assert.deepEqual(result.saved.roots, []);
  assert.deepEqual(result.saved.shortcuts, []);
});

test('una ruta de red como carpeta madre se rechaza y no se guarda', () => {
  const result = runCli(['rutas', 'agregar', '\\\\servidor\\recurso']);
  assert.equal(result.status, 1);
  assert.match(result.stderr, /no se enumeraría/);
  assert.deepEqual(result.saved.roots, []);
});

test('una letra de unidad local se acepta como carpeta madre sin avisos', () => {
  const result = runCli(['rutas', 'agregar', 'R:\\repos-bimpraxis']);
  assert.equal(result.status, 0);
  assert.doesNotMatch(`${result.stdout}${result.stderr}`, /red/i);
  assert.deepEqual(result.saved.roots, ['R:\\repos-bimpraxis']);
});

test('una letra de unidad que no existe se acepta igual', () => {
  const result = runCli(['rutas', 'agregar', 'Q:\\repos']);
  assert.equal(result.status, 0);
  assert.deepEqual(result.saved.roots, ['Q:\\repos']);
});

test('repo rutas sin terminal interactiva explica que hace falta', () => {
  const result = runCli(['rutas']);
  assert.equal(result.status, 1);
  assert.match(result.stderr, /terminal interactiva/);
});

test('un subcomando desconocido muestra el uso', () => {
  const result = runCli(['rutas', 'ver']);
  assert.equal(result.status, 1);
  assert.match(result.stderr, /Uso: repo rutas/);
});

test('repo --ayuda y repo --help muestran todos los comandos y salen con 0', () => {
  for (const flag of ['--ayuda', '--help']) {
    const result = runCli([flag]);
    assert.equal(result.status, 0);
    assert.match(result.stdout, /repo rutas agregar/);
    assert.match(result.stdout, /repo actualizar/);
    assert.match(result.stdout, /--actualizar-catalogo/);
    assert.match(result.stdout, /--instalar/);
  }
});

test('repo rutas --ayuda muestra la ayuda de rutas', () => {
  const result = runCli(['rutas', '--ayuda']);
  assert.equal(result.status, 0);
  assert.match(result.stdout, /repo rutas listar/);
});

// Simula la instalacion global con un npm de mentira: no toca la red ni el equipo.
function runUpdate({ version = '0.0.1' } = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'repo-oc-upd-'));
  const home = join(dir, 'home');
  const appdata = join(dir, 'appdata');
  const pkgDir = join(appdata, 'npm', 'node_modules', 'repo-oc');
  const bin = join(dir, 'bin');
  mkdirSync(home, { recursive: true });
  mkdirSync(bin, { recursive: true });
  if (version) {
    mkdirSync(pkgDir, { recursive: true });
    writeFileSync(join(pkgDir, 'package.json'), JSON.stringify({ name: 'repo-oc', version }));
    writeFileSync(join(appdata, 'npm', 'repo.ps1'), 'shim');
  }
  const script = join(dir, 'fake-npm.mjs');
  writeFileSync(
    script,
    [
      "import { readFileSync, writeFileSync } from 'node:fs';",
      "import { join } from 'node:path';",
      "const file = join(process.env.APPDATA, 'npm', 'node_modules', 'repo-oc', 'package.json');",
      "const pkg = JSON.parse(readFileSync(file, 'utf8'));",
      "pkg.version = process.env.FAKE_VERSION;",
      'writeFileSync(file, JSON.stringify(pkg, null, 2));',
    ].join('\n'),
  );
  const stub = join(bin, 'npm.cmd');
  writeFileSync(stub, `@echo off\r\n"${process.execPath}" "${script}"\r\nexit /b 0\r\n`);
  const result = spawnSync(process.execPath, [join(process.cwd(), 'bin', 'repo.mjs'), 'actualizar'], {
    env: {
      ...process.env,
      USERPROFILE: home,
      HOME: home,
      APPDATA: appdata,
      REPO_OC_NPM: stub,
      FAKE_VERSION: '9.9.9',
    },
    encoding: 'utf8',
  });
  const shim = existsSync(join(appdata, 'npm', 'repo.ps1'));
  const out = { status: result.status, stdout: result.stdout ?? '', stderr: result.stderr ?? '', shim };
  rmSync(dir, { recursive: true, force: true });
  return out;
}

test('repo actualizar actualiza la instalacion global y borra el shim', () => {
  const result = runUpdate();
  assert.equal(result.status, 0);
  assert.match(result.stdout, /Instalada 0\.0\.1/);
  assert.match(result.stdout, /Actualizada 0\.0\.1 → 9\.9\.9/);
  assert.equal(result.shim, false);
});

test('repo actualizar avisa cuando no hay instalacion global', () => {
  const result = runUpdate({ version: '' });
  assert.equal(result.status, 1);
  assert.match(result.stderr, /No hay una instalación global/);
});
