<div align="center">

# OpenCode Rune Usage

**La cuota de OpenCode Go y los presupuestos de Console, dentro de OpenCode (Rune). Sin dashboard aparte.**

*El plugin Usage integrado, publicado como plugin independiente de Rune.*

[![CI](https://github.com/anak1n-twelf/opencode-rune-usage/actions/workflows/ci.yml/badge.svg)](https://github.com/anak1n-twelf/opencode-rune-usage/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)
[![OpenCode Rune](https://img.shields.io/badge/OpenCode%20Rune-1.13-6f42c1)](https://github.com/anomalyco/opencode-rune)
[![Luau](https://img.shields.io/badge/language-Luau%20%28strict%29-4b36b1)](#desarrollo)

[Funciones](#tour-de-funciones) · [Instalación](#instalación) · [Documentación](#documentación) · [Privacidad](#privacidad) · [English](README.md)

</div>

<p align="center">
  <img src="docs/images/usage-dialog.png" alt="Diálogo Usage con ventanas de OpenCode Go y presupuestos de Console" width="640">
</p>

OpenCode Rune Usage es una copia independiente del plugin integrado [`plugins/usage`](https://github.com/anomalyco/opencode-rune/tree/dev/plugins/usage) en `--!strict` Luau de [OpenCode (Rune)](https://github.com/anomalyco/opencode-rune). Muestra la cuota de OpenCode Go y los presupuestos de Console en un diálogo nativo, con la tipografía, los tokens, los iconos y la máquina de estados de la propia app.

- **UI nativa.** Nodos `ui.*` y servicios del host. Nada de DOM, CSS, JavaScript ni ventanas aparte.
- **Local primero.** Los límites vienen del servidor de OpenCode en tu máquina. Sin proxy, telemetría ni credenciales.
- **Autocontenido.** Incluye catálogos propios en inglés y español; no depende de los mensajes integrados del host.

> OpenCode (Rune) ya trae este plugin integrado. Este repo publica el código fuente para estudiarlo, vendorizarlo o modificarlo. Si lo instalas por separado tendrás un segundo comando **Ver uso**; desactiva el plugin **Usage** integrado en **Ajustes → Extensiones → Plugins** si solo quieres esta copia.

## Tour de funciones

### Un comando, un diálogo

| Dónde | Entrada |
| --- | --- |
| Paleta de comandos | **Ver uso** — *Consulta tu cuota de OpenCode Go y los presupuestos de Console* |
| Id del comando | `opencode-rune-usage.view` |

El diálogo es un diálogo Rune normal: chrome del host, tipografía del host y colores semánticos. Sigue el tema y el idioma de la interfaz.

### Ventanas de OpenCode Go

La sección **Uso** muestra las tres ventanas Go — **rodante**, **semanal** y **mensual** — con el porcentaje usado y el tiempo hasta el reinicio. Una lectura en curso conserva en pantalla los datos en caché; las cuentas atrás avanzan en el siguiente minuto, sin despertar la UI en cada frame. El mismo diálogo sigue el tema de la app:

<p align="center">
  <img src="docs/images/usage-dialog-light.png" alt="Diálogo Usage en tema claro" width="480">
</p>

### Presupuestos de Console

La sección **Console** lista los presupuestos del workspace ordenados por lo que te frena primero. Cada fila muestra la etiqueta (todo el gasto, proveedores, precio mínimo, modelos elegidos o cada modelo), lo gastado, lo que queda, la cobertura, el ámbito y notas como *se agota primero*, *pausado* o *incluye búsqueda web*.

- Aparece un aviso de peligro cuando los modelos de pago están pausados o al workspace se le acabaron los créditos.

![Aviso de créditos agotados](docs/images/usage-out-of-credits.png)
- Al agotarse un presupuesto, **Otros modelos siguen funcionando** (o **Cada modelo tiene su propio …**) sugiere un modelo con hueco y ofrece **Cambiar modelo**.
- El pie muestra el próximo reinicio y **Ver detalles**, que abre la página de uso del workspace en el navegador.

![Presupuesto agotado](docs/images/usage-budget-reached.png)

### Insignias en modelos

Los modelos de pago muestran el presupuesto más ajustado que les queda junto al nombre en el selector. Un modelo agotado dice **Presupuesto alcanzado** y se marca como crítico. La insignia usa los mismos datos del composer, así que cambiar de cuenta o de servidor la actualiza.

### Estados explícitos

`loading`, `refreshing`, `ready`, `signed-out` y `failed` forman una única máquina de estados explícita. Cada lectura lleva un número de intento y un timeout de 15 segundos, para que una respuesta tardía o antigua nunca sobrescriba el diálogo actual. Un fallo ofrece **Reintentar**; un servidor sin sesión lo dice en vez de mostrar un error.

### Localización

Toda cadena visible pasa por el servicio `I18n`. El repo incluye `locales/en.json` y `locales/es.json`; los demás idiomas caen a los mensajes ingleses del host.

![Estado sin sesión](docs/images/usage-signed-out.png)

## Instalación

### Requisitos

- **OpenCode (Rune)** con contrato de plugin 1.5 o superior (el manifiesto declara 1.5; la app actual es 1.13).
- El **servidor de OpenCode** debe estar conectado. Las ventanas Go y los presupuestos de Console aparecen solo cuando el servidor los informa.
- No hacen falta Node.js, npm ni compilación: esto es Luau puro.

### Windows (PowerShell)

```powershell
$dir = "$env:APPDATA\rune-opencode\plugins\opencode-rune-usage"
git clone --branch v0.1.0 https://github.com/anak1n-twelf/opencode-rune-usage.git "$dir"
```

### Linux

```bash
git clone --branch v0.1.0 https://github.com/anak1n-twelf/opencode-rune-usage.git \
  "$HOME/.local/share/rune-opencode/plugins/opencode-rune-usage"
```

### macOS

```bash
git clone --branch v0.1.0 https://github.com/anak1n-twelf/opencode-rune-usage.git \
  "$HOME/Library/Application Support/rune-opencode/plugins/opencode-rune-usage"
```

### Verificar

1. Reabre Rune. Cuando pregunte por **Usage**, elige **Activar** (el id es `opencode-rune-usage`).
2. Abre la paleta de comandos y ejecuta **Ver uso**.
3. Si el comando no aparece, mira [Solución de problemas](docs/troubleshooting.md).

Para actualizar, ejecuta `git pull` dentro del clon. Para desinstalar, borra la carpeta y desactiva el plugin en Rune.

## Privacidad y seguridad

- **Una petición local.** El plugin lee `GET /api/experimental/usage/limits` del servidor conectado al abrir el diálogo, al abrir el selector de modelos y tras un paso de sesión correcto.
- **Sin credenciales en el repo.** Ni claves, tokens de acceso, ids de cuenta, títulos de sesión ni rutas personales. El plugin nunca lee tokens de Console del disco.
- **Un solo enlace externo.** **Ver detalles** llama a `System:OpenExternal` del host con la URL de uso del workspace que devuelve el servidor. Nada más sale de la app.

El inventario completo está en [docs/privacy.md](docs/privacy.md).

## Compatibilidad

| | Estado |
| --- | --- |
| OpenCode (Rune), contrato 1.5+ | Soportado |
| Windows, Linux y macOS | Misma carpeta de plugin en los tres |
| Temas claro y oscuro | Sigue el tema de la app |
| Inglés, español | Incluidos; el resto cae al inglés del host |
| OpenCode Electron oficial | No soportado: esto es un plugin Luau de Rune |

La API de plugins de Rune es aditiva. Esta copia declara el contrato original (1.5) y usa solo servicios disponibles ahí, así que host más nuevos la cargan sin cambios.

## Cómo funciona

```text
Diálogo de Rune                 Servidor de OpenCode
┌──────────────────────────┐    ┌─────────────────────────────────┐
│ comando "Ver uso"        │    │ /api/experimental/usage/limits  │
│ ventanas Go / presupuestos│◀───│  { workspace, go, budgets }     │
│ insignias de modelo      │    └─────────────────────────────────┘
│ máquina: cargando → listo│
└──────────────────────────┘    Servicios del host
                                I18n, Models, Server, Dialog, Theme
```

`init.luau` conecta el comando, el diálogo, la caché y las suscripciones. `machine.luau` es la máquina de estados explícita, `limits.luau` interpreta y ordena la respuesta del servidor y `view.luau` dibuja la UI nativa. Ver [docs/architecture.md](docs/architecture.md).

## Desarrollo

```bash
node scripts/check.mjs
```

`scripts/check.mjs` valida el manifiesto, el punto de entrada y todas las claves `I18n:T` contra ambos catálogos. No hay tests de UI automatizados: en Rune se compila, se abre la app y se mira. Para iterar, apunta Rune a la carpeta con `--plugin-dir` y usa el hot reload de Luau.

Más detalle en [docs/development.md](docs/development.md).

## Documentación

| Documento | Contenido |
| --- | --- |
| [Funciones](docs/features.md) | Cada sección, estado y número del diálogo |
| [Instalación](docs/installation.md) | Windows, Linux, macOS, actualizar, desinstalar |
| [Arquitectura](docs/architecture.md) | Archivos, flujo de datos, máquina de estados, insignias |
| [Desarrollo](docs/development.md) | Comprobaciones, hot reload, localización, release |
| [Privacidad](docs/privacy.md) | Inventario de datos y llamadas de red |
| [Solución de problemas](docs/troubleshooting.md) | Problemas comunes |
| [Capturas](docs/screenshots.md) | Cómo se generaron las imágenes |
| [Contribuir](CONTRIBUTING.md) | Issues, PRs, estilo |
| [Seguridad](SECURITY.md) | Reportar vulnerabilidades |
| [Changelog](CHANGELOG.md) | Historial de versiones |

## Licencia

[MIT](LICENSE) © 2026 Anomaly — código original del plugin.
Empaquetado, documentación y extracción de catálogos © 2026 Anak1n (TWELF Tech and Design).

OpenCode es un producto de Anomaly Innovations. Este es un repo comunitario independiente y no está afiliado ni respaldado por OpenCode. «OpenCode Go» se refiere al plan de suscripción que expone la API local de OpenCode.
