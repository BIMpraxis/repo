# Changelog

Formato basado en [Keep a Changelog](https://keepachangelog.com/es-ES/1.1.0/).
Versiones y notas generadas por [semantic-release](https://semantic-release.org/) a partir de Conventional Commits. Las fechas son UTC.

## [1.0.0] - 2026-12-08

### Added
- `repo rutas` con menú para agregar, renombrar y eliminar rutas, y los comandos `repo rutas listar` y `repo rutas agregar`.
- Primer arranque que pide la primera carpeta madre cuando no hay ninguna ruta.
- Entrada «Rutas…» en el menú principal, `repo actualizar`, `repo --ayuda` y `repo --help`.

### Fixed
- Solo la forma UNC prueba que una ruta es de red; cualquier letra de unidad se considera local.
- Las raíces cuya letra no es de confianza se enumeran con un límite de 1500 ms, sin bloquear el menú.
- Los mensajes de instalación ya no avisan de hosts de PowerShell ausentes ni repiten avisos.

### Changed
- Los flags pasan a castellano: `--instalar`, `--desinstalar`, `--simular` y `--actualizar-catalogo`.
- Los literales de la TUI y los mensajes de usuario, en castellano y con tildes.

### Breaking Changes
- `repo --install`, `--uninstall`, `--dry-run` y `--refresh-network-catalog` dejan de funcionar.
- La aplicación reescribe `repoconfig.json` al gestionar rutas, en lugar de limitarse a crearlo.

## [0.1.1] - 2026-09-17

### Changed
- Instalación global en una línea con npm (`repo-oc`) y binario en `bin/repo.mjs` con shebang, sin depender del shim `.ps1`.

## [0.1.0] - 2026-09-16

### Added
- Comando `repo`: menú TUI que lista los repos bajo las carpetas madre configuradas y lanza `opencode --auto` en el elegido.
- Publicación inicial en npm con licencia MIT y README en español e inglés.

[1.0.0]: https://github.com/BIMpraxis/repo/releases/tag/v1.0.0
[0.1.1]: https://github.com/BIMpraxis/repo/releases/tag/v0.1.1
[0.1.0]: https://github.com/BIMpraxis/repo/releases/tag/v0.1.0
