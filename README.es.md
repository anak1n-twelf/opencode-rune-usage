<div align="center">

# Go usage+

**La velocidad de la sesión, tus límites de OpenCode Go, Claude y ChatGPT, y un informe con gráfico, dentro de OpenCode Desktop.**

*Un plugin nativo de OpenCode Desktop (JavaScript). No es el diálogo corto que ya trae la app.*

[English](README.md) · [Funciones](docs/features.md) · [Instalación](docs/installation.md) · [Privacidad](docs/privacy.md)

</div>

<p align="center">
  <img src="docs/images/usage-report.png" alt="Informe de uso: coste cobrado por la Console en 30 días" width="720">
</p>

Go usage+ es el plugin de uso para OpenCode Desktop. Pone la velocidad de la sesión y la cuota de Go en el encabezado, y abre una página de Settings con el gráfico de tokens, el valor a precio de lista y lo que cobró la Console.

La app ya incluye un plugin que se llama **Usage**. Ese solo abre el diálogo **View usage**: tres ventanas de Go y los presupuestos de Console. Este repositorio es el otro, **Go usage+** (`id = "go-usage"`). El integrado puede seguir encendido. Este plugin no lo sustituye.

## Qué incluye

- **Informe** en **Settings → Usage**: Todo / Este equipo / Console, 24 h a 90 días (Todo y Console empiezan en 7 días), Coste / Tokens / Límites, desglose por modelo o por día. En Console el titular es lo cobrado. Los tokens se muestran en compacto; solo el cobro, el valor y el ahorro de caché van en dólares.
- **Todo** junta OpenCode según la Console (si está conectada), Claude y los demás proveedores usados en OpenCode en este equipo, GPT también desde los archivos locales de Codex CLI cuando ChatGPT está conectado, y Claude también desde los archivos de sesión de Claude Code (terminal, escritorio y otras apps) cuando Claude Agent está conectado. Con los botones de arriba ves todos los proveedores, uno o varios. El coste separa lo cobrado del valor a precio de lista.
- **Límites de Claude y ChatGPT** (solo Windows, opcional): aparecen si conectas Claude Agent o ChatGPT en OpenCode. Los dan tu propio Claude Code y tu Codex CLI, que deben estar instalados y con la sesión iniciada; Codex, con la misma cuenta de ChatGPT que OpenCode. Para los límites, el plugin no abre archivos de inicio de sesión ni ve credenciales. Las claves de API no tienen estos límites. No es un producto de Anthropic ni de OpenAI, y sus condiciones se aplican a tus cuentas.
- **Encabezado de la sesión**: un chip de velocidad reciente con mini-gráfica; al pulsarlo abre la tarjeta del último turno (velocidad reciente, media del turno, salida acumulada y pico, con su curva), además de los tiempos del modelo, herramientas, TTFT y la sesión completa. Al lado, un anillo de Go (la ventana más justa entre 5 horas y semanal; el centro es el mes). En **Settings → Usage**, las opciones de visualización permiten mostrar u ocultar el chip de velocidad y el de cuota de la cabecera, y tienen un interruptor aparte para la cuota de la barra de título; el bloque de cuota de la barra lateral conserva su propio interruptor. Los cambios se aplican al momento, sin reiniciar.

<p align="center">
  <img src="docs/images/session-header.png" alt="Encabezado con tok/s y Go restante" width="720">
</p>

- **Panel lateral** con **Open Go usage** (`Ctrl+Alt+U`): ventanas de Go con ritmo, estadísticas de la sesión, actividad, tokens, modelos y herramientas. El menú de una sesión abre el panel de uso de esa sesión, y el menú `+` del compositor ofrece **Informe de uso** y **Actualizar cuota**.
- **Cuota lateral y píldora**: bloque de cuota en el pie oficial de la barra lateral y píldora compacta en el extremo de la barra de título, visible fuera de sesión.
- **Exportar CSV** en las acciones del informe: escribe los tramos del informe actual en la carpeta de datos del plugin y muestra el archivo.
- **Console opcional.** Una clave de lectura de uso se comprueba una vez, se guarda en el almacén de credenciales del sistema y solo se envía a `opencode.ai`.

## Instalación

### Inicio rápido

```bash
opencode plugin add github:anak1n-twelf/opencode-rune-usage#main
```

El `package.json` del paquete exporta `./gui-experimental` a `plugin.toml`. Ejecuta el mismo comando para actualizar. La copia manual de abajo es una alternativa.

```powershell
$dir = "$env:APPDATA\rune-opencode\plugins\go-usage"
git clone https://github.com/anak1n-twelf/opencode-rune-usage.git "$dir"
```

Hace falta OpenCode Desktop oficial: las builds actuales (dev-1391 y posteriores) cargan `init.js`. El manifiesto declara el contrato `1.22`. El árbol `.luau` se retiró el 2026-12-08. Desde 0.4.0 usa el slot oficial `sidebar.footer`, la píldora de cuota en `titlebar.end`, los menús contextuales, `ui.progressBar`/`ui.chart` y la exportación CSV; desde 0.3.0 el chip de cabecera muestra la tarjeta del turno; desde 0.2.4, `plugin.toml` declara las capacidades `network` y `process` que exige el host, y desde 0.8.0 también `secrets`. Si esa carpeta ya es un junction de desarrollo, actualiza ese checkout con git. No clones una segunda copia encima.

## Licencia

[MIT](LICENSE) © 2026 Anak1n (TWELF Tech and Design).
