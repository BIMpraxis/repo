**English version: [README.en.md](README.en.md)**

# repo

Escribes `repo` en PowerShell, eliges un repositorio en un menú y se abre `opencode --auto` en él, en la misma terminal. Al salir de OpenCode, la terminal se queda en la carpeta de ese repositorio.

https://github.com/user-attachments/assets/6ae0ea35-3f04-4c5f-b0ea-779160a3b612

## Cómo funciona

1. Lee `%USERPROFILE%\.repo\repoconfig.json`, que contiene carpetas madre y accesos directos.
2. De cada carpeta madre lista sus subcarpetas como `madre/repo`. Un acceso directo aparece con el nombre que le diste y no se comprueba que exista.
3. Muestra un selector con ventana de doce filas, filtro por texto y flechas; al pasar el cursor enseña la ruta real.
4. Con `Intro` lanza OpenCode en el repositorio elegido y con `Esc` cancela.
5. Al final de la lista están «+ Nuevo repo…», que crea una carpeta, y «Rutas…», que gestiona la configuración.
6. Al cerrar OpenCode, la función `repo` del perfil deja la terminal en la carpeta elegida. La cambia la shell, porque un proceso hijo no puede hacerlo.

Las rutas de red se tratan aparte. Una ruta `\\servidor\recurso` nunca se enumera: se declara como acceso directo y aparece en el menú aunque el servidor esté caído. `%USERPROFILE%\.repo\network-catalog.json` guarda los nombres de esas carpetas y solo se renueva con `repo --actualizar-catalogo`. Al abrir un repositorio de red, `repo` prepara una unidad temporal con `pushd` y la libera con `popd`, porque CMD no admite una UNC como directorio actual.

## Instalación

Requiere **Node.js ≥ 22**, **Git** y **PowerShell** en Windows. Pega esta línea:

```powershell
npm install -g github:BIMpraxis/repo; Remove-Item "$env:APPDATA\npm\repo.ps1" -Force -ErrorAction SilentlyContinue; repo --instalar
```

`repo --instalar` escribe la función `repo` en el perfil de cada PowerShell del `PATH` y es idempotente. Después abre una terminal nueva.

## Actualizar

```powershell
repo actualizar
```

Descarga la última versión desde GitHub, borra el `repo.ps1` que npm vuelve a crear y refresca el perfil con el código nuevo. Sin entrar en la herramienta, la misma tarea:

```powershell
npm install -g github:BIMpraxis/repo; Remove-Item "$env:APPDATA\npm\repo.ps1" -Force -ErrorAction SilentlyContinue; repo --instalar
```

## Desinstalar

```powershell
repo --desinstalar; npm rm -g repo-oc
```

`repo --desinstalar` va primero porque retira el bloque del perfil y lo implementa el propio paquete. Tu configuración sigue en `%USERPROFILE%\.repo\`.

## Configuración

El fichero se crea solo y, si no tiene ninguna ruta, el primer arranque te pide una carpeta madre. Para gestionarlo después:

- `repo rutas` abre el menú de rutas.
- `repo rutas listar` las muestra numeradas; con `--json`, el fichero tal cual.
- `repo rutas agregar <ruta>` agrega una carpeta madre.
- `repo rutas agregar --nombre "<nombre>" "<ruta>"` agrega un acceso directo.

```json
{
  "roots": ["C:\\_repos"],
  "shortcuts": [
    { "name": "Scripts AutoCAD", "path": "\\\\servidor\\recurso\\Scripts AutoCAD" }
  ]
}
```

- `roots`: carpetas madre cuyas subcarpetas se listan como `madre/repo`. Una ruta de red aquí no se enumera.
- `shortcuts`: pares `name` y `path`. El nombre es lo que ves en el menú; la ruta es la dirección exacta que se abre.

En la línea de comandos, una ruta con espacios va entre comillas. Dentro del menú se escribe tal cual.

## Ayuda

`repo --ayuda` o `repo --help` muestra todos los comandos y opciones, y `repo rutas --ayuda` los de rutas.

## Teclas

| Tecla   | Acción                           |
| ------- | -------------------------------- |
| `↑ ↓`   | mover el cursor                  |
| texto   | filtrar la lista                 |
| `Intro` | abrir el repositorio en OpenCode |
| `Esc`   | cancelar                         |

## Verificación

```powershell
npm run check
```

Ejecuta las pruebas, compila los módulos y valida el contenido del paquete y la versión.

## Licencia

MIT — ver [LICENSE](LICENSE).
