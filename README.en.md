**Spanish version: [README.md](README.md)**

# repo

Type `repo` in PowerShell, pick a repository from a menu, and `opencode --auto` opens in it, in the same terminal. When you leave OpenCode, the terminal stays in that repository's folder.

https://github.com/user-attachments/assets/6ae0ea35-3f04-4c5f-b0ea-779160a3b612

## How it works

1. It reads `%USERPROFILE%\.repo\repoconfig.json`, which holds parent folders and shortcuts.
2. For each parent folder it lists its subfolders as `parent/repo`. A shortcut appears under the name you gave it, and its existence is not checked.
3. It shows a selector with a twelve-row window, a text filter and arrow keys; the highlighted row reveals the real path.
4. `Enter` launches OpenCode in the chosen repository and `Esc` cancels.
5. At the end of the list are «+ Nuevo repo…», which creates a folder, and «Rutas…», which manages the configuration.
6. When OpenCode closes, the `repo` function in your profile leaves the terminal in the chosen folder. The shell changes directory because a child process cannot.

Network paths are handled apart. A `\\server\share` path is never enumerated: it is declared as a shortcut and appears in the menu even when the server is down. `%USERPROFILE%\.repo\network-catalog.json` stores the names of those folders and is only refreshed with `repo --actualizar-catalogo`. When you open a network repository, `repo` maps a temporary drive with `pushd` and releases it with `popd`, because CMD does not accept a UNC path as the current directory.

## Install

Requires **Node.js ≥ 22**, **Git** and **PowerShell** on Windows. Paste this line:

```powershell
npm install -g github:BIMpraxis/repo; Remove-Item "$env:APPDATA\npm\repo.ps1" -Force -ErrorAction SilentlyContinue; repo --instalar
```

`repo --instalar` writes the `repo` function into the profile of every PowerShell in `PATH`, and it is idempotent. Open a new terminal afterwards.

## Update

```powershell
repo actualizar
```

It downloads the latest version from GitHub, deletes the `repo.ps1` that npm creates again and refreshes the profile with the new code. Without entering the tool, the same job:

```powershell
npm install -g github:BIMpraxis/repo; Remove-Item "$env:APPDATA\npm\repo.ps1" -Force -ErrorAction SilentlyContinue; repo --instalar
```

## Uninstall

```powershell
repo --desinstalar; npm rm -g repo-oc
```

`repo --desinstalar` goes first because it removes the profile block and is implemented by the package itself. Your configuration stays in `%USERPROFILE%\.repo\`.

## Configuration

The file is created on its own and, if it holds no paths, the first run asks you for a parent folder. To manage it afterwards:

- `repo rutas` opens the routes menu.
- `repo rutas listar` prints them numbered; with `--json`, the file as is.
- `repo rutas agregar <path>` adds a parent folder.
- `repo rutas agregar --nombre "<name>" "<path>"` adds a shortcut.

```json
{
  "roots": ["C:\\_repos"],
  "shortcuts": [
    { "name": "Scripts AutoCAD", "path": "\\\\servidor\\recurso\\Scripts AutoCAD" }
  ]
}
```

- `roots`: parent folders whose subfolders are listed as `parent/repo`. A network path here is not enumerated.
- `shortcuts`: `name` and `path` pairs. The name is what you see in the menu; the path is the exact address that opens.

On the command line, a path with spaces goes in quotes. Inside the menu you type it as is.

## Help

`repo --ayuda` or `repo --help` shows every command and option, and `repo rutas --ayuda` shows the ones for routes.

## Keys

| Key | Action |
|-----|--------|
| `↑ ↓` | move the cursor |
| text | filter the list |
| `Enter` | open the repository in OpenCode |
| `Esc` | cancel |

## Verification

```powershell
npm run check
```

It runs the tests, compiles the modules and validates the package contents and the version.

## License

MIT — see [LICENSE](LICENSE).
