<div align="center">

# Go usage+

**Estadísticas de la sesión, la cuota de OpenCode Go y un informe con gráfico, dentro de OpenCode (Rune).**

*Un plugin nativo de Rune (JavaScript, con un árbol Luau para builds antiguas). No es el diálogo corto que ya trae la app.*

[English](README.md) · [Funciones](docs/features.md) · [Instalación](docs/installation.md) · [Privacidad](docs/privacy.md)

</div>

<p align="center">
  <img src="docs/images/usage-report.png" alt="Informe de uso: coste cobrado por la Console en 30 días" width="720">
</p>

Go usage+ es el plugin de uso para OpenCode (Rune). Pone la velocidad de la sesión y la cuota de Go en el encabezado, y abre una página de Settings con el gráfico de tokens, el valor a precio de lista y lo que cobró la Console.

La app ya incluye un plugin que se llama **Usage**. Ese solo abre el diálogo **View usage**: tres ventanas de Go y los presupuestos de Console. Este repositorio es el otro, **Go usage+** (`id = "go-usage"`). El integrado puede seguir encendido. Este plugin no lo sustituye.

## Qué incluye

- **Informe** en **Settings → Usage**: Este equipo / Console, 24 h a 90 días, Coste / Tokens / Límites, desglose por modelo o por día. En Console el titular es lo cobrado. Los tokens se muestran en compacto; solo el cobro, el valor y el ahorro de caché van en dólares.
- **Encabezado de la sesión**: un chip de tokens por segundo y un anillo de Go (la ventana más justa entre 5 horas y semanal; el centro es el mes).

<p align="center">
  <img src="docs/images/session-header.png" alt="Encabezado con tok/s y Go restante" width="720">
</p>

- **Panel lateral** con **Open Go usage** (`Ctrl+Alt+U`): ventanas de Go con ritmo, estadísticas de la sesión, actividad, tokens, modelos y herramientas.
- **Console opcional.** Una clave de lectura de uso se comprueba una vez, se guarda cifrada y solo se envía a `opencode.ai`.

## Instalación

```powershell
$dir = "$env:APPDATA\rune-opencode\plugins\go-usage"
git clone https://github.com/anak1n-twelf/opencode-rune-usage.git "$dir"
```

Hace falta OpenCode (Rune) oficial: las builds actuales (dev-1391 y posteriores) cargan `init.js`; las builds Luau antiguas con contrato 1.13 o posterior cargan `init.luau`. Si esa carpeta ya es un junction de desarrollo, actualiza ese checkout con git. No clones una segunda copia encima.

## Licencia

[MIT](LICENSE) © 2026 Anak1n (TWELF Tech and Design).
