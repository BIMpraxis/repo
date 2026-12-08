# repo-oc

## Language

**Carpeta madre / madre**: directorio superior que contiene repositorios; la configuración apunta a madres, no a repos. _Avoid_: directorio raíz, carpeta base.

**Repo / repositorio**: carpeta concreta dentro de una madre donde se desarrolla un proyecto. La TUI lista `madre/repo`. _Avoid_: proyecto, módulo.

**Root / raíz**: carpeta madre concreta apuntada en `repoconfig.json`; singular de madres. _Avoid_: carpeta madre en plural.

**Elegido**: item seleccionado por el cursor en la TUI, confirmado con Intro. _Avoid_: seleccionado, marcado, target.

**Nuevo repo**: entrada al final del menú que crea una carpeta dentro de una carpeta madre y lanza OpenCode en ella. _Avoid_: crear repositorio, alta de repo.

**Función `repo`**: bloque que la instalación escribe en el perfil de PowerShell y que, tras cerrar OpenCode, deja la terminal en el directorio del repo elegido. _Avoid_: alias, envoltorio, wrapper.

**Fichero de destino**: fichero temporal en `%TEMP%` donde `repo` escribe la ruta elegida para que la función `repo` haga el `cd`; su nombre lleva el `PID` de la sesión. _Avoid_: fichero de traspaso, fichero de estado.

**Bloque del perfil**: fragmento del perfil de PowerShell delimitado por `# >>> repo-oc >>>` y `# <<< repo-oc <<<` que `repo --install` escribe y `repo --uninstall` retira. _Avoid_: sección, trozo de perfil.

**Lanzar**: ejecutar `opencode --auto` con el repo elegido como cwd actual del proceso hijo. _Avoid_: abrir (ambiguo en Windows entre icono/terminal), ejecutar (genérico).

**Acceso directo**: entrada de `shortcuts` en `repoconfig.json` con nombre visible y ruta exacta; es una dirección, no una copia. Aparece en el menú sin comprobar que exista. _Avoid_: favorito, marcador, enlace.

**Ruta de red**: ruta que empieza por `\\` (UNC). Es el único indicio que permite afirmarlo; una letra de unidad nunca se presume de red, aunque no se haya visto antes. _Avoid_: unidad remota, ruta montada.

**Enumeración con límite**: lectura de una raíz en un proceso hijo con un máximo de 1500 ms. Se aplica a las letras de unidad no conocidas como locales; si se agota, la raíz se omite con un aviso neutro y el menú se dibuja igual. _Avoid_: escaneo, sondeo.

**Menú de rutas**: pantalla que abre `repo rutas`, con alta de carpetas madre y accesos directos, renombrado de ruta y borrado. Usa el mismo selector que el menú de repositorios. _Avoid_: configuración, ajustes.

**Actualizar repo**: `repo actualizar`, reinstala la versión global desde GitHub, borra el shim `repo.ps1` y refresca el bloque del perfil con el código nuevo. _Avoid_: actualizar el catálogo de red, que es `--actualizar-catalogo`.

**Catálogo de red**: archivo local `~/.repo/network-catalog.json` con nombres, rutas, raíz de procedencia y fecha de la última actualización correcta de las madres remotas. Se lee sin validarlo contra la red y solo se renueva con `repo --actualizar-catalogo`. _Avoid_: índice, caché de repos, copia.

**Actualizar carpetas de red**: acción manual, `repo --actualizar-catalogo`, que enumera las raíces remotas y reescribe el catálogo. Nunca ocurre al arrancar, al dibujar el menú ni en segundo plano. _Avoid_: sincronizar, refrescar automáticamente.

**Ayudante UNC**: `bin/launch-unc.cmd`, lote que hace `pushd` a la ruta de red, lanza OpenCode y libera la asignación con `popd`. Se ejecuta con un cwd local porque CMD no admite una UNC como directorio actual. _Avoid_: wrapper, lanzador genérico.

**Publicar**: subir una versión al registro público de npm. Lo hace el CI al llegar cambios a `main`; a mano solo como emergencia. _Avoid_: desplegar.

**Release**: conjunto que produce una publicación: entrada en el CHANGELOG, tag `vX.Y.Z`, release en GitHub y versión en npm. _Avoid_: usar «publicación» para todo el conjunto.

**Publicador de confianza** (trusted publisher): permiso que npm concede a un workflow concreto de GitHub para publicar sin token, mediante OIDC. _Avoid_: token de automatización.

**Provenance** (atestación de procedencia): prueba firmada que npm genera sola al publicar por OIDC y que liga el paquete con el workflow que lo construyó. _Avoid_: firma, certificado.

**Shim**: envoltorio que npm crea en `%APPDATA%\npm` al instalar globalmente (`repo`, `repo.cmd`, `repo.ps1`). En PowerShell gana `repo.ps1` y hay que borrarlo; una vez instalada la **función `repo`**, esta lo eclipsa aunque exista. _Avoid_: wrapper, enlace, alias.

**Instalación desde Git**: instalar el CLI con `npm install -g github:BIMpraxis/repo`, sin registro ni cuenta; es la vía vigente. _Avoid_: instalación desde npm (en pausa).

## Relationships

- Una **carpeta madre** contiene uno o más **repositorios** (subcarpetas directas).
- Un **repositorio** pertenece a exactamente una **carpeta madre**.
- El proceso hijo hereda la terminal del **elegido** por la TUI; al terminar, la **función `repo`** deja la terminal en el directorio del repositorio **elegido**.
- El **fichero de destino** comunica la ruta del **elegido** desde el proceso hijo hasta la **función `repo`**.
- El **bloque del perfil** contiene la **función `repo`**.
- Un **release** agrupa una **publicación**, un tag y una entrada de CHANGELOG.
- Un **publicador de confianza** autoriza exactamente un workflow; sin él, la **publicación** desde el CI falla.
- Una **publicación** sube solo los archivos declarados en `files`; el resto del repositorio no viaja.
- Un **shim** es el punto de entrada del comando instalado; su variante `.ps1` rompe la TUI y la **función `repo`** lo eclipsa.
- Un **acceso directo** es una dirección del menú: no se enumera, no se valida contra la red y compite con las raíces locales por la misma clave de ruta.
- Una **ruta de red** es una dirección UNC y nunca se enumera. Cualquier otra raíz absoluta se considera local.
- Una raíz cuya letra no es conocida se enumera con **límite de tiempo** en un proceso hijo; si no responde, se omite.
- El **menú de rutas** escribe `repoconfig.json` de forma atómica y conserva las claves que no conoce.
- El **catálogo de red** solo alimenta el menú desde disco; **actualizar carpetas de red** es la única acción que consulta las raíces remotas.
- El **ayudante UNC** recibe el destino por variable de entorno y devuelve el código de salida de OpenCode, nunca una letra de unidad temporal.

## Example dialogue

> **Dev:** ¿`repo` guarda la lista en algún sitio o se relee cada vez?  
> **Experto:** Se relee; `repoconfig.json` contiene solo las madres y los **accesos directos**, y los repos locales se escanean en cada arranque. Las entradas de red salen del **catálogo de red**, que no se consulta contra la red.

> **Dev:** ¿Quién escribe `repoconfig.json`, yo o el programa?  
> **Experto:** Los dos. El **menú de rutas** lo reescribe cuando agregas, renombras o eliminas algo, y también el primer arranque. También puedes editarlo a mano: el programa respeta las claves que no conoce.

> **Dev:** Entonces, ¿si el servidor está apagado el menú tarda?  
> **Experto:** No. Dibujar el menú no toca la red: ni las raíces remotas ni los accesos directos se comprueban. El acceso ocurre solo al abrir un destino o al ejecutar **actualizar carpetas de red**.

> **Dev:** ¿Por qué no hace el `cd` el propio `repo.mjs`?  
> **Experto:** Porque un proceso hijo no puede cambiar el directorio de su shell; lo hace la **función `repo`** leyendo el **fichero de destino**. Ese fichero guarda siempre la ruta original, nunca la letra temporal del **ayudante UNC**.

> **Dev:** ¿Entonces publico yo el paquete cuando quiera sacar versión?  
> **Experto:** No: tú solo escribes el commit y lo subes a `main`. El **release** (versión, CHANGELOG, tag y **publicación**) lo hace el CI.

## Flagged ambiguities

- "instalar" puede significar `npm install -g repo-oc` (paquete de npm global) o `npm install . -g` (probar la copia local) — se resuelve por contexto.
