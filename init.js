// Go usage+ for OpenCode Rune: what the built-in Usage plugin (a "View usage" dialog with the Go allowance and
// Console budgets, plus model-picker badges) does not show. Ported from opencode-go-usage (OpenCode Desktop).
//
// - session.header: the session statistics chip (tok/s; turns, LLM/tool time, TTFT and TPS in a popover);
// - session.header: the Go quota chip (the tighter of 5-hour/weekly as a ring, used or remaining);
// - sidebar.footer: the Go quota block above the sidebar footer, as Desktop mounts it;
// - the same quota surfaces show the Claude plan's limits when OpenCode's Claude Agent is set up (claude.js);
// - Settings: the usage report (local stats or the Console export, charts, breakdowns, tools, pace) and the
//   display preferences.

const plugin = require("@opencode/plugin");
const ui = require("@opencode/ui");
const model = require("./model");
const Limits = require("./limits");
const Claude = require("./claude");
const GPT = require("./gpt");
const SS = require("./sessionstats");
const util = require("./util");
const consoleLib = require("./console");
const Report = require("./report");
const CompactLatch = require("./compactlatch");
const PopoverLayout = require("./popoverlayout");

const CHIP_TEXT = Object.freeze({ size: 12, color: "text-muted", tabular: true, noWrap: true });
const ROW_LABEL = Object.freeze({ size: 12, color: "text-weak" });
const ROW_VALUE = Object.freeze({ size: 12, color: "text-strong", tabular: true, textAlign: "end" });

function isTable(value) {
  return typeof value === "object" && value !== null;
}

function vals(t) {
  if (Array.isArray(t)) {
    return t;
  }
  return isTable(t) ? Object.values(t) : [];
}

// "YYYY-MM-DD" of a UTC day (os.date("!%Y-%m-%d") in the Luau).
function utcDate(ms) {
  return new Date(Math.floor(ms / 1000) * 1000).toISOString().slice(0, 10);
}

const MONTH_ABBR = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

module.exports = plugin.defineWindow((ctx) => {
  const f = util.new(ctx);
  const sessions = ctx.GetService("Sessions");
  const composer = ctx.GetService("Composer");
  const system = ctx.GetService("System");
  const popover = ctx.GetService("Popover");
  const layout = ctx.GetService("Layout");
  const commands = ctx.GetService("Commands");
  const store = ctx.GetService("Store");

  // What the header chip and the sidebar block show; the defaults are what Desktop's version showed.
  // Visibility switches are read with `model.prefShown`, so a store saved before they existed keeps them on.
  const display = store.Value("displayPreferences", {
    chip: "remaining",
    sidebar: "remaining",
    number: "monthly",
    showStatsChip: true,
    showQuotaChip: true,
    showQuotaTitlebar: true,
  });
  // A store of its own: `sidebarPreferences` held the bottom strip's switch, a surface this panel no
  // longer has, and an explicit false there would hide the new block.
  const bottomPrefs = store.Value("sidebarQuota", { showQuota: true });

  const limits = Limits.new(ctx);
  const claude = Claude.new(ctx);
  const gpt = GPT.new(ctx);
  const statsStore = SS.newStore(ctx);
  // Contract numbers are not capabilities: the fork keeps `Layout.OpenSession` as its signal for
  // fork-only fields (`PopoverSpec.surface` and `TitlebarItemView.variant`).
  let forkHost = false;
  try {
    forkHost = typeof layout.OpenSession === "function";
  } catch (err) {
    forkHost = false;
  }
  // A plugin popover is bare unless `PopoverSpec.surface` asks for the host's card, and official Rune
  // has no such field: its popovers draw no frame at all. There the plugin draws the app's card
  // itself; the fork asks the host, so the glass and the elevation stay the app's.
  // `width` fixes the card's width and lets it shrink to the room the host leaves, so a scroll inside can take over.
  function popoverCard(content, width) {
    if (forkHost) {
      return content;
    }
    const card = { radius: 12, border: "border-weak", fill: "surface-1", shadow: "floating" };
    if (width !== undefined) {
      return ui.col({ ...card, w: width, shrink: true, minH: 0 }, [content]);
    }
    return ui.box(card, [content]);
  }
  // A calm clock for the reset countdowns: one redraw every 30 seconds, stopped as the plugin goes away.
  const clock = ctx.CreateSignal();
  // Holds the header chips compact briefly so a narrow window cannot flip them back and forth. Its redraw
  // rides the clock signal, which both header chips read.
  const compactLatch = CompactLatch.createCompactLatch({
    now: () => Date.now(),
    schedule: setTimeout,
    cancel: clearTimeout,
    onChange: () => {
      clock.Fire();
    },
  });
  let disposed = false;
  ctx.Disposing.Connect(() => {
    disposed = true;
    compactLatch.dispose();
  });
  task.spawn(async () => {
    while (!disposed) {
      await task.wait(30);
      if (!disposed) {
        clock.Fire();
      }
    }
  });

  // The window's size as the `window.overlay` slot receives it: no service has it. The slot draws nothing. Only a
  // change of the popover's layout redraws it.
  const windowSize = { width: undefined, height: undefined };
  const popoverLayoutChanged = ctx.CreateSignal();
  function quotaPopoverLayout() {
    const _ = popoverLayoutChanged.Version();
    return PopoverLayout.choose(windowSize, layout.Narrow());
  }
  try {
    ctx.AddSlot({
      id: "window-size",
      at: "window.overlay",
      render: (_view, props) => {
        const before = PopoverLayout.choose(windowSize, false);
        windowSize.width = props.width;
        windowSize.height = props.height;
        const after = PopoverLayout.choose(windowSize, false);
        if (before.width !== after.width || before.dense !== after.dense) {
          setTimeout(() => {
            if (!disposed) {
              popoverLayoutChanged.Fire();
            }
          }, 0);
        }
        return undefined;
      },
    });
  } catch (err) {
    // Host without the slot: Layout.Narrow() decides alone.
  }

  // Official 1.22 has the sidebar.footer slot. If a host rejects the contribution, the sidebar
  // quota settings stay hidden instead of breaking the rest of the plugin.
  let hasQuotaStrip = false;
  try {
    ctx.AddSlot({ id: "sidebar", at: "sidebar.footer", render: renderSidebarQuota });
    hasQuotaStrip = true;
  } catch (err) {
    hasQuotaStrip = false;
  }
  const report = Report.new(ctx, { fmt: f, limits: limits, display: display, bottom: bottomPrefs, showBottom: hasQuotaStrip, providers: reportProviders, gptLinked: (dir) => gpt.want(dir) !== undefined });

  function openReport() {
    layout.OpenSettings("report");
  }

  function refreshQuota() {
    const dir = routedDir() ?? "";
    task.spawn(async () => {
      await Promise.all([limits.refresh(dir), claude.refresh(dir), gpt.refresh(dir)]);
    });
  }

  function routedDir() {
    const routed = sessions.Routed();
    return routed ? routed.directory ?? undefined : undefined;
  }

  // -------------------------------------------------------------------------------------------------------------
  // Session statistics chip

  // Returns [stats, turn] where turn is the newest settled assistant turn summary.
  function statsFor(sessionId) {
    const s = sessions.Get(sessionId);
    if (!s) {
      return [undefined, undefined];
    }
    return statsStore.get(s.serverId, sessionId, s.messagesVersion);
  }

  function countsText(stats) {
    return f.t("stats.counts", { turns: stats.turns, steps: stats.steps });
  }

  function renderStatsChip(view, props) {
    const _ = statsStore.changed.Version() + clock.Version() + display.Version();
    if (!model.prefShown(display.Get(), "showStatsChip")) {
      return undefined;
    }
    const sessionId = props.sessionId;
    if (!sessionId) {
      return undefined;
    }
    const [stats, turn] = statsFor(sessionId);
    if (!stats || stats.steps === 0) {
      return undefined;
    }
    const compact = compactLatch.resolve("stats:" + sessionId, props.compact === true);
    const recent = turn ? turn.recentTps ?? turn.turnTps : undefined;
    const shown = recent !== undefined ? recent : SS.sessionTps(stats);
    const counts = countsText(stats);
    const key = "gu-stats-" + sessionId;
    const label = shown !== undefined ? counts + " · " + f.tps(shown) : counts;
    const helpLines = [label];
    if (turn) {
      helpLines.push(f.t("stats.recent") + ": " + f.tps(turn.recentTps));
      helpLines.push(f.t("stats.turnAvg") + ": " + f.tps(turn.turnTps));
      helpLines.push(f.t("stats.turnOutput") + ": " + f.t("stats.tokens", { tokens: f.compact(turn.outputTokens) }));
      helpLines.push(f.t("stats.peak") + ": " + f.tps(turn.peakTps));
    }
    // The icon always leads: a one-step turn has no speed history, and a tiny chart in the header read as noise.
    const children = [ui.icon("gauge", { color: "icon-weak" })];
    if (!compact) {
      // "999.9 tok/s" at size 12 tabular is about 11 * 7 pt: a minimum-width end-aligned slot keeps the
      // chip from changing width as the value ticks, and still grows for a longer figure instead of running
      // over the icon.
      children.push(
        shown !== undefined
          ? ui.row({ minW: 77, shrink: false, justify: "end", align: "center" }, [
              ui.text(f.tps(shown), CHIP_TEXT, { color: "text-muted", textAlign: "end" }),
            ])
          : ui.text(counts, CHIP_TEXT, { color: "text-muted" }),
      );
    }
    // The slot's root element takes the slot's own id, so the anchor (keyed) element sits inside a wrapper.
    return ui.row({ align: "center" }, [
      ui.row(
        {
          key: key,
          gap: 6,
          px: 8,
          h: 28,
          radius: 6,
          align: "center",
          hover: "surface-hover",
          press: "surface-press",
          role: "button",
          focusable: true,
          label: label,
          help: helpLines.join("\n"),
          onPress: () => {
            popover.Toggle({ id: "stats", anchorKey: key, triggerKey: key, side: "bottom", align: "end", data: { sessionId: sessionId } });
          },
        },
        children,
      ),
    ]);
  }

  function metricCell(key, label, value) {
    return ui.col({ key: key, gap: 3, w: 0, grow: 1, shrink: true, minW: 0 }, [
      ui.text(label, { size: 11, color: "text-weak", truncate: true }),
      ui.text(value, { size: 12, weight: "semibold", color: "text-strong", tabular: true, noWrap: true }),
    ]);
  }

  // The newest settled turn: the speed large, a small chart beside it that only hints at the changes, and how it
  // compares with the session's average.
  function turnHero(turn, stats) {
    // A chart needs a shape: under five points it is a bare diagonal, so the figure stands alone instead.
    const trend = turn.trendSpeeds && turn.trendSpeeds.length >= 5 ? turn.trendSpeeds : undefined;
    const spark = trend ? sparkline(trend, 84, 24, "gu-spark", f.t("stats.recent")) : undefined;
    const children = [
      ui.row({ gap: 6, align: "center" }, [
        ui.icon("gauge", { color: "icon-weak" }),
        ui.text(f.t("stats.recent"), { size: 12, color: "text-weak", truncate: true, grow: 1, shrink: true, minW: 0 }),
        ui.text(f.t("stats.counts", { turns: stats.turns, steps: stats.steps }), { size: 11, color: "text-weaker", noWrap: true }),
      ]),
      ui.row({ gap: 12, align: "center", justify: "between" }, [
        ui.row({ gap: 6, align: "end" }, [
          ui.text(f.decimal(turn.recentTps, 0), { size: 30, weight: "semibold", color: "text-strong", tabular: true, noWrap: true, lineHeight: 34 }),
          ui.text(f.t("stats.tpsUnit"), { size: 13, color: "text-weak", pb: 5 }),
        ]),
        ...(spark !== undefined ? [spark] : []),
      ]),
    ];
    const average = SS.sessionTps(stats);
    if (average !== undefined && average > 0) {
      const change = Math.round((turn.recentTps / average - 1) * 100);
      const key = Math.abs(change) < 5 ? "stats.vsSame" : change < 0 ? "stats.vsBelow" : "stats.vsAbove";
      children.push(ui.text(f.t(key, { percent: Math.abs(change) }), { size: 11, color: "text-weak", wrap: true }));
    }
    return ui.col({ key: "gu-turn", gap: 4 }, children);
  }

  // The statistics on their own: the popover frames them and the side panel sets them under its own
  // "This session" heading. Speeds share one row in tok/s; the times and the output follow. The two times are not
  // drawn as shares of one bar: a step's time can include the tools it ran.
  function statsContent(stats, turn, withTitle) {
    const children = [];
    if (turn) {
      children.push(turnHero(turn, stats));
    } else if (withTitle) {
      children.push(
        ui.row({ gap: 6, align: "center", shrink: true, minW: 0 }, [
          ui.icon("gauge", { color: "icon-weak" }),
          ui.text(f.t("stats.title"), { size: 12, color: "text-weak", truncate: true, grow: 1, shrink: true, minW: 0 }),
          ui.text(f.t("stats.counts", { turns: stats.turns, steps: stats.steps }), { size: 11, color: "text-weaker", noWrap: true }),
        ]),
      );
    }
    const speeds = [];
    const average = SS.sessionTps(stats);
    if (turn) {
      speeds.push(metricCell("turn-avg", f.t("stats.cellTurn"), f.decimal(turn.turnTps, 0)));
    }
    if (average !== undefined) {
      speeds.push(metricCell("session-avg", f.t("stats.cellSession"), f.decimal(average, 0)));
    }
    if (turn) {
      speeds.push(metricCell("turn-peak", f.t("stats.peak"), f.decimal(turn.peakTps, 0)));
    }
    if (speeds.length > 0) {
      children.push(ui.row({ gap: 12, align: "start" }, speeds));
    }
    const times = [];
    if (stats.ttftSteps > 0) {
      times.push(metricCell("ttft", f.t("stats.cellFirst"), SS.formatDuration(stats.ttftMs / stats.ttftSteps)));
    }
    if (stats.llmMs > 0) {
      times.push(metricCell("llm", f.t("stats.cellModel"), SS.formatDuration(stats.llmMs)));
    }
    if (stats.toolMs > 0) {
      times.push(metricCell("tools", f.t("stats.cellTools"), SS.formatDuration(stats.toolMs)));
    }
    if (times.length > 0) {
      if (children.length > 0) {
        children.push(ui.divider());
      }
      children.push(ui.row({ gap: 12, align: "start" }, times));
    }
    return ui.col({ gap: 12 }, children);
  }

  function renderStatsPopover(_view, props) {
    const sessionId = isTable(props.data) ? props.data.sessionId : undefined;
    if (typeof sessionId !== "string") {
      return undefined;
    }
    const [stats, turn] = statsFor(sessionId);
    const _ = statsStore.changed.Version();
    if (!stats) {
      return popoverCard(ui.col({ pad: 12 }, [ui.shimmer(f.t("stats.title"), ROW_LABEL)]));
    }
    return popoverCard(ui.col({ pad: 14 }, [statsContent(stats, turn, true)]));
  }

  // -------------------------------------------------------------------------------------------------------------
  // Go quota chip

  function resetText(resetsAt, now) {
    const left = resetsAt - now;
    return left < 60_000 ? f.t("resets.soon") : f.t("resets.in", { duration: model.duration(left) });
  }

  function shownText(w, mode) {
    if (w.limited) {
      return f.t("pace.limited");
    }
    return f.t(mode === "used" ? "used" : "left", { percent: Math.floor(model.shownPercent(w, mode) + 0.5) });
  }

  // Desktop's 16px ring (chip.tsx `Ring`): a track, the short window's share as an arc from twelve o'clock and,
  // in the centre, the monthly share as a small pie. Drawn as SVG so it looks as it did, not as a loading spinner.
  const theme = ctx.GetService("Theme");
  const images = ctx.GetService("Images");
  const GO_PROVIDER = "opencode-go";
  const ringCache = {};

  // Returns [rgb, opacity].
  function rgbOpacity(color, alpha) {
    const hex = theme.Resolve(color);
    const rgb = hex.slice(0, 7);
    let a = 1;
    if (hex.length >= 9) {
      const pair = hex.slice(7, 9);
      a = (/^[0-9a-fA-F]+$/.test(pair) ? parseInt(pair, 16) : 255) / 255;
    }
    return [rgb, a * alpha];
  }

  function levelInk(level) {
    if (level >= 2) {
      return rgbOpacity("status-danger", 1);
    } else if (level === 1) {
      return rgbOpacity("status-warning", 1);
    }
    return rgbOpacity("text-base", 0.62);
  }

  function fmt(n) {
    let s = n.toFixed(3);
    s = s.replace(/0+$/, "");
    s = s.replace(/\.$/, "");
    return s;
  }

  function sectorPath(cx, cy, r, percent) {
    const share = Math.min(Math.max(percent, 0), 100) / 100;
    if (share <= 0) {
      return "";
    }
    if (share >= 1) {
      return `M${fmt(cx)} ${fmt(cy - r)}A${fmt(r)} ${fmt(r)} 0 1 1 ${fmt(cx)} ${fmt(cy + r)}A${fmt(r)} ${fmt(r)} 0 1 1 ${fmt(cx)} ${fmt(cy - r)}Z`;
    }
    const angle = share * 2 * Math.PI;
    const x = cx + r * Math.sin(angle);
    const y = cy - r * Math.cos(angle);
    return `M${fmt(cx)} ${fmt(cy)}L${fmt(cx)} ${fmt(cy - r)}A${fmt(r)} ${fmt(r)} 0 ${share > 0.5 ? 1 : 0} 1 ${fmt(x)} ${fmt(y)}Z`;
  }

  function ringImage(percent, level, inner) {
    const size = 16;
    const c = 8;
    const r = c - 1;
    const circ = 2 * Math.PI * r;
    const [track, trackA] = rgbOpacity("text-base", 0.09);
    const [ink, inkA] = levelInk(level);
    const p = Math.min(Math.max(percent, 0), 100);
    const parts = [
      `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 ${size} ${size}" fill="none">`,
      `<circle cx="${c}" cy="${c}" r="${r}" stroke="${track}" stroke-opacity="${fmt(trackA)}" stroke-width="2"/>`,
    ];
    if (p > 0) {
      parts.push(
        `<circle cx="${c}" cy="${c}" r="${r}" stroke="${ink}" stroke-opacity="${fmt(inkA)}" stroke-width="2" stroke-linecap="round" stroke-dasharray="${fmt(circ)} ${fmt(circ)}" stroke-dashoffset="${fmt(circ * (1 - p / 100))}" transform="rotate(-90 ${c} ${c})"/>`,
      );
    }
    if (inner) {
      const dot = Math.max(2, r - 3.25);
      const [dotInk, dotA] = levelInk(inner.level);
      parts.push(`<circle cx="${c}" cy="${c}" r="${fmt(dot)}" fill="${track}" fill-opacity="${fmt(trackA)}"/>`);
      const d = sectorPath(c, c, dot, inner.percent);
      if (d !== "") {
        parts.push(`<path d="${d}" fill="${dotInk}" fill-opacity="${fmt(dotA)}"/>`);
      }
    }
    parts.push("</svg>");
    const svg = parts.join("");
    return svgImage(svg);
  }

  // Claude's glyph: one upright bar per window (5 hours, then the week), so its shape alone tells it from Go's ring.
  function barsImage(windows, mode) {
    const width = 5;
    const gap = 2;
    const height = 14;
    const left = (16 - (windows.length * width + (windows.length - 1) * gap)) / 2;
    const [track, trackA] = rgbOpacity("text-base", 0.09);
    const parts = ['<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 16 16" fill="none">'];
    windows.forEach((w, i) => {
      const x = fmt(left + i * (width + gap));
      const share = Math.min(Math.max(model.shownPercent(w, mode), 0), 100) / 100;
      // A window near its limit keeps a visible stub, so its colour shows even with nothing left.
      const fill = Math.max(share * height, w.level >= 1 ? 2 : 0);
      parts.push(`<rect x="${x}" y="1" width="${width}" height="${height}" rx="1.5" fill="${track}" fill-opacity="${fmt(trackA)}"/>`);
      if (fill > 0) {
        const [ink, inkA] = levelInk(w.level);
        const rx = fmt(Math.min(1.5, fill / 2));
        parts.push(`<rect x="${x}" y="${fmt(1 + height - fill)}" width="${width}" height="${fmt(fill)}" rx="${rx}" fill="${ink}" fill-opacity="${fmt(inkA)}"/>`);
      }
    });
    parts.push("</svg>");
    return svgImage(parts.join(""));
  }

  // GPT's glyph: one horizontal bar per window (5 hours on top, week below), filled from the left, so its shape alone
  // tells it from Go's ring and Claude's upright bars.
  function railsImage(windows, mode) {
    const width = 14;
    const height = 4;
    const [track, trackA] = rgbOpacity("text-base", 0.09);
    const parts = ['<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 16 16" fill="none">'];
    windows.slice(0, 2).forEach((w, i) => {
      const y = i === 0 ? 2.5 : 9.5;
      const share = Math.min(Math.max(model.shownPercent(w, mode), 0), 100) / 100;
      const fill = Math.max(share * width, w.level >= 1 ? 2 : 0);
      parts.push(`<rect x="1" y="${y}" width="${width}" height="${height}" rx="2" fill="${track}" fill-opacity="${fmt(trackA)}"/>`);
      if (fill > 0) {
        const [ink, inkA] = levelInk(w.level);
        parts.push(`<rect x="1" y="${y}" width="${fmt(fill)}" height="${height}" rx="${fmt(Math.min(2, fill / 2))}" fill="${ink}" fill-opacity="${fmt(inkA)}"/>`);
      }
    });
    parts.push("</svg>");
    return svgImage(parts.join(""));
  }

  // Keeps at most 24 images (Rune allows 32 per plugin) and drops the least recently used one, never one just drawn.
  function svgImage(svg) {
    let id = ringCache[svg];
    if (id !== undefined) {
      delete ringCache[svg];
      ringCache[svg] = id;
      return id;
    }
    const keys = Object.keys(ringCache);
    if (keys.length >= 24) {
      images.Release(ringCache[keys[0]]);
      delete ringCache[keys[0]];
    }
    id = images.FromSvg(svg);
    if (id !== undefined && id !== null) {
      ringCache[svg] = id;
    }
    return id;
  }

  // Per-step speed sparkline for the session card and the header chip, drawn by the host's chart
  // (`ui.chart kind: "sparkline"`). Non-positive samples are still dropped; with none there is no chart.
  function sparkline(speeds, width, height, key, label) {
    const values = [];
    if (Array.isArray(speeds)) {
      for (const v of speeds) {
        if (typeof v === "number" && Number.isFinite(v) && v > 0) {
          values.push(v);
        }
      }
    }
    if (values.length < 2) {
      return undefined;
    }
    const props = {
      kind: "sparkline",
      series: [{ values: values, color: "text-base" }],
      w: width,
      h: height,
      height: height,
      shrink: false,
      label: label,
    };
    if (key !== undefined) {
      props.key = key;
    }
    return ui.chart(props);
  }

  function renderQuotaChip(view, props) {
    const _ = display.Version();
    if (!model.prefShown(display.Get(), "showQuotaChip")) {
      return undefined;
    }
    const compact = compactLatch.resolve("quota:" + (props.sessionId ?? ""), props.compact === true);
    return renderQuotaChipView(view, props, compact);
  }

  // The 16px glyph of one provider: Go's ring with the month in its centre, Claude's upright bars, or GPT's rails.
  function quotaGlyph(kind, windows, mode) {
    const [short, month] = model.chipReadings(windows);
    const image =
      kind === "claude"
        ? barsImage(windows, mode)
        : kind === "gpt"
          ? railsImage(windows, mode)
          : ringImage(
              model.shownPercent(short, mode),
              short.level,
              month ? { percent: model.shownPercent(month, mode), level: month.level } : undefined,
            );
    return image !== undefined && image !== null
      ? ui.image({ image: image, w: 16, h: 16 })
      : ui.progressCircle({
          percentage: model.shownPercent(short, mode),
          size: 16,
          strokeWidth: 2,
          progress: model.levelColor(short.level),
        });
  }

  // `titlebar`: the pill at the titlebar's end, with Go's and Claude's glyphs and no text.
  function renderQuotaChipView(view, props, compact, titlebar) {
    const dir = props.directory ?? routedDir();
    const entry = limits.want(dir, Limits.SLOW);
    const _ = limits.changed.Version() + clock.Version() + display.Version();
    const now = system.Now();
    const goWindows = model.viewWindows(entry.info, now);
    const [claudeReading, claudeWindows] = claudeFor(dir, now);
    const [gptReading, gptWindows] = gptFor(dir, now);
    // The header chip shows only the provider of the model in use, and nothing for a provider with no limits here.
    // The titlebar pill draws Go and Claude, Go first.
    const provider = titlebar ? undefined : providerInUse(props.sessionId);
    const kindOf = (p) => (p === Claude.PROVIDER ? "claude" : GPT.isProvider(p) ? "gpt" : p === GO_PROVIDER ? "go" : undefined);
    if (!titlebar && provider !== undefined && kindOf(provider) === undefined) {
      return undefined;
    }
    const fallback = claudeWindows.length > 0 && goWindows.length === 0 ? Claude.PROVIDER : GO_PROVIDER;
    const kind = titlebar ? (claudeWindows.length > 0 && goWindows.length === 0 ? "claude" : "go") : kindOf(provider ?? fallback);
    const windowsBy = { go: goWindows, claude: claudeWindows, gpt: gptWindows };
    const windows = windowsBy[kind];
    const reading = kind === "claude" ? claudeReading : kind === "gpt" ? gptReading : undefined;
    const [short, month] = model.chipReadings(windows);
    if (!short) {
      if (!titlebar) {
        return undefined;
      }
      const empty = ringImage(0, 0, undefined);
      return ui.row({ align: "center" }, [
        ui.row(
          {
            key: "gu-quota-" + (props.sessionId ?? ""),
            px: 8,
            h: 28,
            radius: 6,
            align: "center",
            role: "button",
            label: f.t("chip.title"),
            help: entry.error !== undefined ? f.t("error.title") : f.t("chip.title"),
          },
          [
            empty !== undefined && empty !== null
              ? ui.image({ image: empty, w: 16, h: 16 })
              : ui.progressCircle({ percentage: 0, size: 16, strokeWidth: 2 }),
          ],
        ),
      ]);
    }
    const prefs = display.Get();
    const mode = prefs.chip ?? "remaining";
    const numbered = prefs.number === "short" ? short : month ?? short;
    const limited = short.limited || (month !== undefined && month.limited);
    const level = Math.max(short.level, month ? month.level : 0);
    const prefix = kind === "claude" ? "claude.chip." : kind === "gpt" ? "gpt.chip." : "chip.";
    const titleKey = kind === "claude" ? "claude.title" : kind === "gpt" ? "gpt.title" : "chip.title";
    const text = limited
      ? f.t(prefix + "limited")
      : f.t(prefix + (mode === "used" ? "label" : "labelLeft"), { percent: Math.floor(model.shownPercent(numbered, mode) + 0.5) });
    const summary = [f.t(titleKey)];
    for (const w of windows) {
      summary.push(f.t("window." + w.key) + ": " + shownText(w, mode) + " · " + resetText(w.resetsAt, now));
    }
    const note = reading ? providerNote(kind, reading, now) : undefined;
    if (note !== undefined) {
      summary.push(f.t(kind === "gpt" ? "gpt.name" : "claude.name") + ": " + note);
    }
    const key = "gu-quota-" + (props.sessionId ?? "");
    const children = [quotaGlyph(kind, windows, mode)];
    if (titlebar) {
      const otherKind = kind === "claude" ? "go" : "claude";
      if (windowsBy[otherKind].length > 0) {
        children.push(quotaGlyph(otherKind, windowsBy[otherKind], mode));
      }
    }
    if (!compact) {
      children.push(
        ui.text(text, CHIP_TEXT, { color: level >= 2 ? "status-danger" : level === 1 ? "status-warning" : "text-muted" }),
      );
    }
    return ui.row({ align: "center" }, [
      ui.row(
        {
          key: key,
          gap: 6,
          px: 8,
          h: 28,
          radius: 6,
          align: "center",
          hover: "surface-hover",
          press: "surface-press",
          role: "button",
          focusable: true,
          label: f.t(titleKey),
          help: summary.join("\n"),
          onPress: () => {
            popover.Toggle({ id: "quota", anchorKey: key, triggerKey: key, side: "bottom", align: "end", data: { directory: props.directory } });
          },
        },
        children,
      ),
    ]);
  }

  // -------------------------------------------------------------------------------------------------------------
  // Claude limits (claude.js): shown beside Go where OpenCode's Claude Agent provider is set up

  // Returns [reading, windows].
  function claudeFor(dir, now) {
    const reading = claude.want(dir);
    const _ = claude.changed.Version();
    return [reading, reading ? Claude.windows(reading.meters, now) : []];
  }

  // Returns [reading, windows].
  function gptFor(dir, now) {
    const reading = gpt.want(dir);
    const _ = gpt.changed.Version();
    return [reading, reading ? GPT.windows(reading.meters, now) : []];
  }

  // The provider of the model selected in the composer, so the chip changes as soon as another model is picked;
  // for a session the composer is not on, the one it runs with.
  function providerInUse(sessionId) {
    const routed = sessions.Routed();
    const selected = !sessionId || (routed && routed.id === sessionId) ? composer.Model() : undefined;
    if (selected) {
      return selected.providerId;
    }
    const s = sessionId ? sessions.Get(sessionId) : undefined;
    return s ? s.providerId : undefined;
  }

  // Why a provider's numbers are missing or old; undefined while they are current.
  function providerNote(id, reading, now) {
    const old = reading.updatedAt !== undefined && now - reading.updatedAt >= 900_000;
    const parts = [];
    if (reading.error !== undefined && (old || reading.updatedAt === undefined || reading.error !== "network")) {
      parts.push(f.t(id + ".error." + reading.error));
    }
    if (old) {
      parts.push(f.t("updated", { ago: model.duration(now - reading.updatedAt) }));
    }
    return parts.length > 0 ? parts.join(" ") : undefined;
  }

  // Claude and GPT for the report's limits, where each is set up.
  function reportProviders(dir, now) {
    return [
      ["claude", ...claudeFor(dir, now)],
      ["gpt", ...gptFor(dir, now)],
    ]
      .filter(([, reading]) => reading)
      .map(([id, reading, windows]) => ({
        id: id,
        name: f.t(id + ".name"),
        title: f.t(id + ".title"),
        windows: windows,
        note: providerNote(id, reading, now),
      }));
  }

  function providerBody(id, reading, windows, now, mode, dense) {
    const children = dense ? denseRows(windows, now, mode) : quotaRows(windows, now, mode);
    const note = providerNote(id, reading, now);
    if (note !== undefined) {
      children.push(ui.text(note, { size: 11, color: "text-weak", wrap: true, w: "full" }));
    } else if (windows.length === 0) {
      children.push(ui.shimmer(f.t(id + ".loading"), ROW_LABEL));
    }
    return ui.col({ w: "full", gap: dense ? 4 : 10 }, children);
  }

  // One row per window: name and share, bar, pace and reset.
  function quotaRows(windows, now, mode) {
    const rows = [];
    for (const w of windows) {
      const shown = model.shownPercent(w, mode);
      rows.push(
        ui.col({ key: w.key, gap: 4 }, [
          ui.row({ justify: "between", gap: 16 }, [
            ui.text(f.t("window." + w.key), ROW_LABEL, { color: "text-base" }),
            ui.text(shownText(w, mode), ROW_VALUE, {
              color: w.level >= 2 ? "status-danger" : w.level === 1 ? "status-warning" : "text-strong",
            }),
          ]),
          ui.progressBar({ w: "full", value: Math.max(shown, 0), max: 100, tone: model.levelTone(w.level), height: 4 }),
          ui.row({ justify: "between", gap: 16 }, [
            ui.text(f.t("pace." + w.pace), { size: 11, color: "text-weaker" }),
            ui.text(resetText(w.resetsAt, now), { size: 11, color: "text-weaker" }),
          ]),
        ]),
      );
    }
    return rows;
  }

  // The popover's rows in a small window, one line per window as in the sidebar block: name, bar, share, time to the
  // reset. The pace and the full wording are in the tooltip.
  function denseRows(windows, now, mode) {
    return windows.map((w) => {
      const summary = f.t("window." + w.key) + ": " + shownText(w, mode) + " · " + f.t("pace." + w.pace) + " · " + resetText(w.resetsAt, now);
      return ui.row({ key: w.key, w: "full", gap: 8, align: "center", label: summary, help: summary }, [
        ...barCells(w, mode),
        ui.text(model.duration(w.resetsAt - now), { size: 11, color: "text-weaker", tabular: true, textAlign: "end", w: 50, noWrap: true }),
      ]);
    });
  }

  function renderQuotaPopover(view, props) {
    const dir = (isTable(props.data) ? props.data.directory : undefined) ?? routedDir();
    const entry = limits.want(dir, Limits.SLOW);
    const _ = limits.changed.Version() + clock.Version() + display.Version();
    const now = system.Now();
    const mode = display.Get().chip ?? "remaining";
    const [claudeReading, claudeWindows] = claudeFor(dir, now);
    const [gptReading, gptWindows] = gptFor(dir, now);
    const goWindows = model.viewWindows(entry.info, now);
    const { width, dense } = quotaPopoverLayout();
    const heading = (text, windows) => {
      const title = ui.text(text, { size: 13, weight: "semibold", color: "text-strong" });
      if (!dense || windows.length === 0) {
        return title;
      }
      // What the two figures at the end of each line are.
      return ui.row({ w: "full", gap: 8, justify: "between", align: "center" }, [
        title,
        ui.text(f.t(mode === "used" ? "popover.columnsUsed" : "popover.columnsLeft"), { size: 11, color: "text-weaker", truncate: true, shrink: true, minW: 0, textAlign: "end" }),
      ]);
    };
    const body = [];
    if (goWindows.length > 0 || (!claudeReading && !gptReading)) {
      body.push(
        heading(f.t("chip.title"), goWindows),
        ui.col({ w: "full", gap: dense ? 4 : 10 }, dense ? denseRows(goWindows, now, mode) : quotaRows(goWindows, now, mode)),
      );
    }
    const section = (titleKey, id, reading, windows) => {
      if (!reading) {
        return;
      }
      if (body.length > 0) {
        body.push(ui.divider());
      }
      body.push(heading(f.t(titleKey), windows), providerBody(id, reading, windows, now, mode, dense));
    };
    section("claude.title", "claude", claudeReading, claudeWindows);
    section("gpt.title", "gpt", gptReading, gptWindows);
    const gap = dense ? 6 : 10;
    // The limits scroll when even this layout does not fit; the two actions stay in view under them.
    return popoverCard(
      ui.col({ w: "full", shrink: true, minH: 0 }, [
        ui.col({ key: "gu-quota-scroll", w: "full", shrink: true, minH: 0, scrollY: true }, [
          ui.col({ w: "full", px: 12, pt: 12, gap: gap }, body),
        ]),
        ui.row({ w: "full", px: 12, pt: gap, pb: 12, gap: 6, justify: "end", wrap: true }, [
          ui.button({
            key: "gu-quota-details",
            text: f.t("chip.details"),
            variant: "ghost-muted",
            size: "small",
            onPress: () => {
              popover.Close();
              // The built-in Usage plugin's dialog: the full allowance and budgets.
              if (!commands.Run("usage.view")) {
                openReport();
              }
            },
          }),
          ui.button({
            key: "gu-quota-report",
            text: f.t("chip.report"),
            variant: "neutral",
            size: "small",
            onPress: () => {
              popover.Close();
              openReport();
            },
          }),
        ]),
      ]),
      width,
    );
  }

  // -------------------------------------------------------------------------------------------------------------
  // Sidebar quota (Desktop's sidebar block above the footer)

  // Official 1.22 has the `sidebar.footer` slot; its props carry the workspace folder.

  // Desktop's sidebar quota (sidebar.tsx): one block per provider. Its tooltip says whether the numbers are used or left. Above the sidebar's footer, where Desktop mounted it.
  function renderSidebarQuota(view, props) {
    const _ = limits.changed.Version() + clock.Version() + display.Version() + bottomPrefs.Version() + gpt.changed.Version();
    // Shown unless the user turned it off: an older store that never held the key keeps its default.
    if (bottomPrefs.Get().showQuota === false) {
      return undefined;
    }
    const entry = limits.want(props.directory ?? routedDir(), Limits.SLOW);
    const now = system.Now();
    const [, claudeWindows] = claudeFor(props.directory ?? routedDir(), now);
    const [, gptWindows] = gptFor(props.directory ?? routedDir(), now);
    const mode = display.Get().sidebar ?? "remaining";
    const rows = [
      ...sidebarRows("go", f.t("sidebar.title"), model.viewWindows(entry.info, now), now, mode),
      ...sidebarRows("claude", f.t("claude.name"), claudeWindows, now, mode),
      ...sidebarRows("gpt", f.t("gpt.name"), gptWindows, now, mode),
    ];
    if (rows.length === 0) {
      return undefined;
    }
    return ui.col(
      {
        key: "gu-sidebar-quota",
        w: "full",
        gap: 4,
        px: 8,
        py: 8,
        // The chat area's background, so the block reads apart from the session list above it.
        fill: "bg-base",
        border: "border-weak",
        radius: 8,
        hover: "surface-hover",
        role: "button",
        label: f.t("chip.title"),
        help: f.t(mode === "used" ? "sidebar.used" : "sidebar.remaining"),
        onPress: () => {
          layout.TogglePanel("usage");
        },
      },
      rows,
    );
  }

  // A window on one line: short name, bar and share.
  function barCells(w, mode) {
    const shown = model.shownPercent(w, mode);
    return [
      ui.text(f.t("window." + w.key + ".short"), { size: 12, color: "text-weak", noWrap: true, w: 46 }),
      ui.col({ grow: 1, shrink: true, minW: 0 }, [
        // A window near its limit keeps a visible stub, so its colour shows even with nothing left.
        ui.progressBar({ w: "full", value: Math.max(shown, w.level >= 1 ? 3 : 0), max: 100, tone: model.levelTone(w.level), height: 4 }),
      ]),
      ui.text(String(Math.floor(shown + 0.5)) + "%", {
        size: 12,
        weight: "semibold",
        tabular: true,
        textAlign: "end",
        w: 34,
        noWrap: true,
        color: w.level >= 2 ? "status-danger" : w.level === 1 ? "status-warning" : "text-strong",
      }),
    ];
  }

  // One provider in the sidebar block: its name with the tightest window's reset, then one bar per window; nothing
  // without windows.
  function sidebarRows(id, title, windows, now, mode) {
    if (windows.length === 0) {
      return [];
    }
    const most = model.tightest(windows);
    const left = most.resetsAt - now;
    const name = f.t("window." + most.key + ".short");
    const resets = left > 0 ? f.t("sidebar.windowResets", { window: name, duration: model.duration(left) }) : f.t("sidebar.windowResetsSoon", { window: name });
    const rows = [
      ui.row({ key: id + "-head", gap: 8, justify: "between", align: "center", mt: id === "go" ? 0 : 8 }, [
        ui.text(title, { size: 12, weight: "semibold", color: "text-base", noWrap: true }),
        ui.text(resets, { size: 11, color: "text-weaker", truncate: true, shrink: true, minW: 0, textAlign: "end" }),
      ]),
    ];
    for (const w of windows) {
      rows.push(ui.row({ key: id + "-" + w.key, gap: 8, align: "center" }, barCells(w, mode)));
    }
    return rows;
  }

  // -------------------------------------------------------------------------------------------------------------
  // Contributions

  ctx.AddSlot({ id: "stats", at: "session.header", order: -20, render: renderStatsChip });
  ctx.AddSlot({ id: "quota", at: "session.header", order: -10, render: renderQuotaChip });
  // The compact quota pill at the titlebar's end stays visible outside a session too. Reuses the
  // header chip render in its compact form, using the slot's workspace folder, and follows its own
  // visibility switch instead of the session-header quota chip's.
  ctx.AddSlot({
    id: "quota-titlebar",
    at: "titlebar.end",
    render: (view, props) => {
      const _ = display.Version();
      if (!model.prefShown(display.Get(), "showQuotaTitlebar")) {
        return undefined;
      }
      return renderQuotaChipView(view, { directory: props.directory, sessionId: props.sessionId }, true, true);
    },
  });
  // Rune caches the whole titlebar as one region and rebuilds it only when its inputs change: the
  // theme, zoom, the sidebar opening or closing, and what the titlebar items of plugins read in
  // `show`. What a `titlebar.end` slot reads is not among them, so the pill drawn at start (before
  // the first reading) stayed until the sidebar was toggled. This item is never shown: its `show`
  // reads what the pill reads, which puts those signals among the titlebar's inputs, so a new
  // reading rebuilds the titlebar and the slot with it. `alwaysInTitlebar` keeps it a titlebar
  // input in the sidebar layout too.
  try {
    ctx.AddTitlebarItem({
      id: "quota-refresh",
      alwaysInTitlebar: true,
      show: () => {
        const _ = limits.changed.Version() + clock.Version() + display.Version();
        limits.want(routedDir(), Limits.SLOW);
        claudeFor(routedDir(), system.Now());
        return undefined;
      },
    });
  } catch (err) {
    // Host without titlebar items: the pill still shows after the titlebar's next rebuild.
  }
  const statsSpec = { id: "stats", title: f.t("stats.title"), width: 320, render: renderStatsPopover };
  const quotaSpec = { id: "quota", title: f.t("section.limits"), width: PopoverLayout.WIDTH, render: renderQuotaPopover };
  if (forkHost) {
    // The app's popover card and material, as Desktop's Popover draws them. Fork-only: official
    // Rune has no `surface` field, so there `popoverCard` draws the card instead (above).
    statsSpec.surface = true;
    quotaSpec.surface = true;
  }
  ctx.AddPopover(statsSpec);
  ctx.AddPopover(quotaSpec);

  const reportEntries = [
    { id: "display", title: f.t("display.title"), keywords: "chip header used remaining monthly weekly bottom usado restante mensual semanal barra" },
  ];
  if (hasQuotaStrip) {
    reportEntries.push({ id: "quota", title: f.t("sidebar.showQuota") });
  }
  ctx.AddSettingsPage({
    id: "report",
    title: f.t("report.nav"),
    description: f.t("report.description"),
    icon: "usage",
    entries: reportEntries,
    render: report.render,
    renderActions: report.renderActions,
  });

  ctx.AddCommand({
    id: "report",
    title: f.t("command.report"),
    description: f.t("report.description"),
    keywords: "usage report tokens cost chart opencode go console informe uso coste grafico",
    run: openReport,
  });
  ctx.AddCommand({
    id: "refresh",
    title: f.t("command.refresh"),
    keywords: "opencode go usage limits quota refresh uso limites cuota actualizar",
    run: refreshQuota,
  });
  if (forkHost) {
    // Fork only: Rune draws this as a round icon at the foot of the left sidebar. The
    // official app keeps the report in Settings and the command palette instead.
    ctx.AddTitlebarItem({
      id: "usage",
      show: () => {
        const item = { label: f.t("report.nav"), title: f.t("command.report"), icon: "usage" };
        item.variant = "icon";
        return item;
      },
      run: openReport,
    });
  }
  // Session row menu: open the usage panel for that session.
  try {
    ctx.AddMenuItem({
      menu: "session.row",
      id: "session-usage",
      order: 40,
      title: f.t("menu.sessionUsage"),
      icon: "usage",
      run: (sessionId) => {
        layout.OpenPanel("usage", { sessionId: sessionId });
      },
    });
  } catch (err) {
    // Host without the session.row menu.
  }
  // Composer "+" menu: reuse the report and quota refresh actions.
  try {
    ctx.AddMenuItem({
      menu: "composer.add",
      id: "composer-report",
      order: 40,
      title: f.t("menu.usageReport"),
      icon: "usage",
      run: openReport,
    });
  } catch (err) {
    // Host without the composer.add menu.
  }
  try {
    ctx.AddMenuItem({
      menu: "composer.add",
      id: "composer-refresh-quota",
      order: 41,
      title: f.t("menu.refreshQuota"),
      icon: "refresh",
      run: refreshQuota,
    });
  } catch (err) {
    // Host without the composer.add menu.
  }

  // -------------------------------------------------------------------------------------------------------------
  // Your usage: the local stats for today, 7 or 30 days, as Desktop's UsagePanel shows them (panel.tsx Details).

  const server = ctx.GetService("Server");
  // Its own Console client for the graph's cross-device days; the report has another for its export.
  const con = consoleLib.new(ctx);
  const usageChanged = ctx.CreateSignal();
  const USAGE_TTL = 60_000;
  const usage = {
    range: "week",
    data: undefined,
    at: 0,
    loading: false,
    failed: false,
    gen: 0,
  };

  // Returns [from, to].
  function usageBounds(range) {
    const now = system.Now();
    if (range === "today") {
      // The local day so far, as Desktop's rangeBounds (midnight in the user's zone).
      const offset = system.UtcOffset(now) * 1000;
      return [now - ((((now + offset) % 86_400_000) + 86_400_000) % 86_400_000), now];
    }
    return [now - (range === "month" ? 30 : 7) * 86_400_000, now];
  }

  function usageReload() {
    const [from, to] = usageBounds(usage.range);
    usage.gen += 1;
    const gen = usage.gen;
    usage.loading = true;
    task.spawn(async () => {
      const res = await server.RequestAsync("GET", `/api/experimental/session/stats?from=${Math.floor(from)}&to=${Math.floor(to)}&tools=detail`);
      if (disposed || gen !== usage.gen) {
        return;
      }
      usage.loading = false;
      usage.at = system.Now();
      if (res.ok && isTable(res.json) && isTable(res.json.data)) {
        usage.data = res.json.data;
        usage.failed = false;
      } else {
        usage.failed = true;
      }
      usageChanged.Fire();
    });
  }

  function usageWant() {
    if ((usage.data === undefined || system.Now() - usage.at > USAGE_TTL) && !usage.loading) {
      usageReload();
    }
  }

  function usagePick(range) {
    if (usage.range === range) {
      return;
    }
    usage.range = range;
    usage.data = undefined;
    usage.at = 0;
    usage.failed = false;
    usageChanged.Fire();
  }

  // The year behind the panel's contribution graph (panel.tsx): 52 full weeks back, Sunday first, in UTC.
  const i18n = ctx.GetService("I18n");
  const year = { data: undefined, activity: undefined, at: 0, loading: false, gen: 0 };
  const YEAR_TTL = 300_000;

  function utcToday() {
    const t = new Date(Math.floor(system.Now() / 1000) * 1000);
    return model.daysFromCivil(t.getUTCFullYear(), t.getUTCMonth() + 1, t.getUTCDate());
  }

  // Returns [from, to].
  function heatBounds() {
    const now = system.Now();
    const today = utcToday();
    // 1970-01-01 was a Thursday: this lands on the Sunday of this week, then 51 weeks back.
    const sunday = today - ((((today + 4) % 7) + 7) % 7);
    return [(sunday - 51 * 7) * 86_400_000, now];
  }

  function dayKey(index) {
    return utcDate(index * 86_400_000);
  }

  function dayMs(date) {
    const m = /^(\d+)-(\d+)-(\d+)$/.exec(date);
    if (!m) {
      return 0;
    }
    return model.daysFromCivil(Number(m[1]), Number(m[2]), Number(m[3])) * 86_400_000;
  }

  function monthLabel(date) {
    // "Nov 3" or "3 nov": the alphabetic run is the month's name in the interface language.
    const words = i18n.Date(dayMs(date) + 43_200_000, "monthDay");
    const m = /[A-Za-z]+/.exec(String(words));
    return m ? m[0] : MONTH_ABBR[new Date(Math.floor(dayMs(date) / 1000) * 1000).getUTCMonth()];
  }

  function yearReload() {
    const [from, to] = heatBounds();
    year.gen += 1;
    const gen = year.gen;
    year.loading = true;
    task.spawn(async () => {
      const res = await server.RequestAsync(
        "GET",
        `/api/experimental/session/stats?from=${Math.floor(from)}&to=${Math.floor(to)}&tools=none&timezone=UTC`,
      );
      if (disposed || gen !== year.gen) {
        return;
      }
      year.loading = false;
      year.at = system.Now();
      if (res.ok && isTable(res.json) && isTable(res.json.data)) {
        year.data = res.json.data;
      }
      const activity = year.data && isTable(year.data.activity) ? vals(year.data.activity) : [];
      // Console covers every device; merge its 90-day export by the larger count per UTC day, as
      // panel.tsx's mergeActivityDays does.
      if (con.connected()) {
        const exported = await con.export("90d");
        if (exported.ok && typeof exported.csv === "string") {
          const merged = {};
          for (const day of activity) {
            if (typeof day.date === "string") {
              merged[day.date] = day.steps ?? 0;
            }
          }
          const remote = {};
          for (const row of consoleLib.parse(exported.csv)) {
            if (row.day !== "") {
              remote[row.day] = (remote[row.day] ?? 0) + row.requests;
            }
          }
          for (const [day, steps] of Object.entries(remote)) {
            merged[day] = Math.max(merged[day] ?? 0, steps);
          }
          const list = [];
          for (const [day, steps] of Object.entries(merged)) {
            list.push({ date: day, steps: steps });
          }
          year.activity = list;
        }
      }
      usageChanged.Fire();
    });
  }

  function yearWant() {
    if ((year.data === undefined || system.Now() - year.at > YEAR_TTL) && !year.loading) {
      yearReload();
    }
  }

  // Model names come from the server's model list, a cached read safe in a render (report.js's catalog).
  function usageModelName(providerID, id) {
    const dir = routedDir();
    const q = dir ? "?location%5Bdirectory%5D=" + server.EncodeUri(dir) : "";
    const models = server.Resource("/api/model" + q, 1);
    const list = models.json && isTable(models.json.data) ? vals(models.json.data) : [];
    for (const m of list) {
      if (m.id === id && (m.providerID === providerID || providerID === "")) {
        return m.name ?? id;
      }
    }
    return id;
  }

  function usageTile(label, value, hint) {
    const kids = [
      ui.text(label, { size: 11, color: "text-weak" }),
      ui.text(value, { size: 15, weight: "semibold", color: "text-strong", tabular: true }),
    ];
    if (hint !== undefined) {
      kids.push(ui.text(hint, { size: 10, color: "text-weaker" }));
    }
    return ui.col({ gap: 2, grow: 1, shrink: true, minW: 0 }, kids);
  }

  // The contribution graph: weeks of seven UTC days, the busiest day spread over four green levels.
  // HEAT[level] for level 0..4.
  const HEAT = [
    ["surface-3", 1.0],
    ["status-success", 0.28],
    ["status-success", 0.52],
    ["status-success", 0.76],
    ["status-success", 1.0],
  ];

  // The days to draw: the merged console list, or a stats document's activity.
  function heatWeeks(activity) {
    const counts = {};
    for (const day of activity) {
      if (typeof day.date === "string") {
        counts[day.date] = day.steps ?? 0;
      }
    }
    const [from] = heatBounds();
    const fromDay = Math.floor(from / 86_400_000);
    // Runs to the Saturday that closes this week, so the last column is as tall as the rest: days
    // still to come draw as empty squares rather than a ragged edge.
    let endDay = utcToday();
    endDay += 6 - ((((endDay + 4) % 7) + 7) % 7);
    const days = [];
    let peak = 1;
    for (let index = fromDay; index <= endDay; index++) {
      const steps = counts[dayKey(index)] ?? 0;
      peak = Math.max(peak, steps);
      days.push({ date: dayKey(index), steps: steps });
    }
    const weeks = [];
    let at = 0;
    while (at < days.length) {
      const cells = [];
      for (let k = 1; k <= 7; k++) {
        const day = days[at];
        if (day) {
          const level = day.steps === 0 ? 0 : Math.min(4, Math.max(1, Math.ceil((day.steps / peak) * 4)));
          cells.push({ date: day.date, steps: day.steps, level: level });
          at += 1;
        } else {
          cells.push({ outside: true });
        }
      }
      weeks.push({ days: cells });
    }
    // A month's name on the first column that starts it, three columns clear of the last one.
    // `index` is the 1-based column number, as in the Luau.
    let lastMonth = "";
    let lastLabel = -3;
    for (const [i0, week] of weeks.entries()) {
      const index = i0 + 1;
      let firstDay = undefined;
      for (const cell of week.days) {
        if (!cell.outside && cell.date) {
          firstDay = cell;
          break;
        }
      }
      if (firstDay) {
        const name = monthLabel(firstDay.date);
        const dayOfMonth = Number(firstDay.date.slice(8, 10)) || 0;
        if (index === 1 || (dayOfMonth <= 7 && name !== lastMonth && index - lastLabel >= 3)) {
          week.month = name;
          lastMonth = name;
          lastLabel = index;
        }
      }
    }
    return weeks;
  }

  function usageHeatmap(view, width) {
    yearWant();
    const activity = year.activity ?? (year.data && isTable(year.data.activity) ? vals(year.data.activity) : []);
    const weeks = heatWeeks(activity);
    if (weeks.length === 0) {
      return undefined;
    }
    let total = 0;
    let first = undefined;
    for (const week of weeks) {
      for (const cell of week.days) {
        total += cell.steps ?? 0;
        if (first === undefined && !cell.outside && (cell.steps ?? 0) > 0) {
          first = cell.date;
        }
      }
    }
    const cols = weeks.length;
    const panel = Math.max(width ?? 420, 300);
    const gap = panel >= 460 ? 2 : 1;
    const cellW = (panel - 32 - 22 - (cols - 1) * gap) / cols;
    const cellH = Math.max(4, Math.min(9, Math.floor(cellW + 0.5)));
    // Month names pinned over the column each one starts.
    const months = [];
    for (const [i0, week] of weeks.entries()) {
      const index = i0 + 1;
      if (week.month) {
        months.push(
          ui.text(week.month, {
            key: "m" + index,
            size: 9,
            color: "text-weaker",
            noWrap: true,
            pin: { left: 22 + (index - 1) * (cellW + gap), top: 0 },
          }),
        );
      }
    }
    const columns = [];
    for (const [i0, week] of weeks.entries()) {
      const index = i0 + 1;
      const cells = [];
      for (const [d0, cell] of week.days.entries()) {
        const dayIndex = d0 + 1;
        const entry = HEAT[cell.level ?? 0];
        const fill = entry[0];
        const alpha = entry[1];
        cells.push(
          ui.box({
            key: String(index * 10 + dayIndex),
            w: "full",
            h: cellH,
            radius: 2,
            fill: fill,
            opacity: cell.outside ? 0 : alpha,
            help:
              cell.outside || !cell.date
                ? undefined
                : f.t("activity.steps", { date: i18n.Date(dayMs(cell.date) + 43_200_000, "monthDay"), count: cell.steps ?? 0 }),
          }),
        );
      }
      columns.push(ui.col({ key: "w" + index, gap: gap, grow: 1, minW: 0 }, cells));
    }
    const dayNames = { 2: "activity.mon", 4: "activity.wed", 6: "activity.fri" };
    const dayLabels = [];
    for (let index = 1; index <= 7; index++) {
      const kids = [];
      if (dayNames[index]) {
        kids.push(ui.text(f.t(dayNames[index]), { size: 9, color: "text-weaker", noWrap: true }));
      }
      dayLabels.push(ui.box({ key: "d" + index, h: cellH, justify: "center" }, kids));
    }
    const legend = [ui.text(f.t("activity.less"), { size: 10, color: "text-weak" })];
    for (let level = 0; level <= 4; level++) {
      const entry = HEAT[level];
      legend.push(ui.box({ key: "l" + level, w: 9, h: 9, radius: 2, fill: entry[0], opacity: entry[1] }));
    }
    legend.push(ui.text(f.t("activity.more"), { size: 10, color: "text-weak" }));
    const connected = con.connected();
    let sourceText = f.t(connected ? "activity.sourceBoth" : "activity.sourceLocal");
    if (first !== undefined) {
      sourceText += " · " + f.t("activity.from", { date: i18n.Date(dayMs(first) + 43_200_000, "monthDayYear") });
    }
    let sourceNode;
    if (connected) {
      sourceNode = ui.text(sourceText, { size: 10, color: "text-weaker", grow: 1, shrink: true });
    } else {
      sourceNode = ui.box(
        {
          key: "gu-heat-connect",
          role: "button",
          label: f.t("activity.connectConsole"),
          radius: 4,
          px: 3,
          py: 1,
          hover: "surface-hover",
          onPress: () => {
            layout.OpenSettings("report");
          },
        },
        [ui.text(f.t("activity.connectConsole"), { size: 10, color: "text-weak" })],
      );
    }
    return ui.col({ w: "full", gap: 6 }, [
      ui.row({ w: "full", gap: 8, align: "center" }, [
        ui.text(f.t("section.activity"), { size: 11, weight: "semibold", color: "text-weak" }),
        ui.text(f.t("activity.total", { count: total }), { size: 10, color: "text-weaker" }),
      ]),
      ui.box({ w: "full", h: 12 }, months),
      // The day names ride in the grid's 22 pt start padding, so the squares take the full width.
      ui.box({ w: "full" }, [
        ui.col({ w: 18, gap: gap, pin: { left: 0, top: 0 } }, dayLabels),
        ui.row({ w: "full", gap: gap, pl: 22 }, columns),
      ]),
      ui.row({ w: "full", gap: 8, align: "center", wrap: true, pt: 2 }, [
        sourceNode,
        ui.box({ grow: 1 }),
        ui.row({ gap: 3, align: "center" }, legend),
      ]),
    ]);
  }

  function usageTokens(data) {
    const t = data.tokens ?? {};
    const cache = t.cache ?? {};
    // Desktop's panel legend (styles.css .gu-legend): input is the text colour at 70 %, output the
    // accent, reasoning the accent at 45 %, and cache read an outlined swatch.
    // The bar carries the fresh tokens only: panel.tsx's tokenParts() is input, output and reasoning,
    // and the cache read is a legend swatch on its own. Putting the cache in the bar made its traffic
    // (tens of times the fresh tokens) swallow the rest.
    const parts = [
      { key: "input", label: f.t("tokens.input"), color: "text-strong", alpha: 0.7, value: t.input ?? 0 },
      { key: "output", label: f.t("tokens.output"), color: "status-info", alpha: 1, value: t.output ?? 0 },
      { key: "reasoning", label: f.t("tokens.reasoning"), color: "status-info", alpha: 0.45, value: t.reasoning ?? 0 },
    ];
    const segments = [];
    const legend = [];
    function legendRow(part) {
      return ui.row({ key: part.key, gap: 6, align: "center", help: part.help }, [
        ui.box({
          w: 8,
          h: 8,
          radius: 2,
          fill: part.color,
          opacity: part.alpha,
          border: part.outline ? "text-weaker" : undefined,
        }),
        ui.text(part.label, { size: 11, color: "text-weak", grow: 1, shrink: true }),
        ui.text(f.compact(part.value), { size: 11, color: "text-strong", tabular: true }),
      ]);
    }
    for (const part of parts) {
      segments.push(
        ui.box({
          key: part.key,
          h: 8,
          grow: Math.max(part.value, 0.0001),
          fill: part.color,
          opacity: part.alpha,
        }),
      );
      legend.push(legendRow(part));
    }
    legend.push(
      legendRow({
        key: "cache",
        label: f.t("tokens.cache"),
        color: "surface-3",
        alpha: 1,
        outline: true,
        value: cache.read ?? 0,
        help: f.t("tokens.cacheHint"),
      }),
    );
    return ui.col({ gap: 6 }, [
      ui.text(f.t("section.tokens"), { size: 11, weight: "semibold", color: "text-weak" }),
      ui.row({ w: "full", h: 8, radius: 4, clip: true, gap: 2 }, segments),
      ui.col({ gap: 3 }, legend),
    ]);
  }

  function usageModels(data) {
    if (!isTable(data.models) || vals(data.models).length === 0) {
      return undefined;
    }
    const groups = {};
    const order = [];
    for (const entry of vals(data.models)) {
      const id = entry.model.id;
      let group = groups[id];
      if (!group) {
        group = { id: id, providerID: entry.model.providerID, steps: 0, fresh: 0, cache: 0, tokens: 0, name: undefined };
        groups[id] = group;
        order.push(id);
      }
      const t = entry.tokens ?? {};
      const cache = t.cache ?? {};
      group.steps += entry.steps ?? 0;
      group.fresh += (t.input ?? 0) + (t.output ?? 0) + (t.reasoning ?? 0);
      group.cache += (cache.read ?? 0) + (cache.write ?? 0);
      // Every token the provider processed, as report-model.ts's `processed()`: a cache read is
      // billed usage too. Ranking by fresh tokens alone put a free stealth model that re-sends
      // ~450 k-token contexts above the model that really handles the most traffic.
      group.tokens += (t.input ?? 0) + (t.output ?? 0) + (t.reasoning ?? 0) + (cache.read ?? 0) + (cache.write ?? 0);
      group.name = group.name ?? entry.model.name ?? undefined;
    }
    // Most processed tokens first, the row's own number: steps break a tie, then the id.
    order.sort((a, b) => {
      const left = groups[a];
      const right = groups[b];
      if (left.tokens !== right.tokens) {
        return left.tokens > right.tokens ? -1 : 1;
      }
      if (left.steps !== right.steps) {
        return left.steps > right.steps ? -1 : 1;
      }
      return a < b ? -1 : a > b ? 1 : 0;
    });
    const peak = Math.max(1, groups[order[0]].tokens);
    const rows = [];
    for (const id of order) {
      const group = groups[id];
      const name = group.name ?? usageModelName(group.providerID, id);
      rows.push(
        ui.col(
          {
            key: id,
            gap: 3,
            help: f.t("model.breakdown", { fresh: f.compact(group.fresh), cache: f.compact(group.cache) }),
          },
          [
            ui.row({ w: "full", gap: 8, align: "center" }, [
              ui.text(name, { size: 12, color: "text-base", grow: 1, shrink: true, truncate: true }),
              ui.text(f.compact(group.tokens), { size: 11, color: "text-strong", tabular: true }),
            ]),
            ui.row({ w: "full", h: 3, radius: 2, fill: "surface-3", clip: true }, [
              ui.box({ h: 3, grow: Math.max((group.tokens / peak) * 100, 0.0001), fill: "status-info" }),
              ui.box({ h: 3, grow: Math.max(100 - (group.tokens / peak) * 100, 0.0001) }),
            ]),
            ui.text(
              f.t("model.steps", { count: group.steps }) +
                (group.cache > 0 ? " · " + f.t("model.cache", { value: f.compact(group.cache) }) : ""),
              { size: 10, color: "text-weaker" },
            ),
          ],
        ),
      );
    }
    return ui.col({ gap: 8 }, [
      ui.text(f.t("section.models"), { size: 11, weight: "semibold", color: "text-weak" }),
      ui.col({ gap: 8 }, rows),
    ]);
  }

  function usageTools(data) {
    const tools = data.tools;
    if (!isTable(tools) || tools.mode === "none") {
      return undefined;
    }
    const totals = tools.totals ?? {};
    const calls = totals.calls ?? 0;
    if (calls === 0) {
      return undefined;
    }
    const rate = calls > 0 ? ((totals.succeeded ?? 0) / calls) * 100 : 100;
    const rows = [];
    if (tools.mode === "detail" && isTable(tools.usage)) {
      const list = [...vals(tools.usage)];
      list.sort((a, b) => {
        const ca = a.calls ?? 0;
        const cb = b.calls ?? 0;
        return ca > cb ? -1 : cb > ca ? 1 : 0;
      });
      for (const [i0, entry] of list.entries()) {
        if (i0 + 1 > 4) {
          break;
        }
        rows.push(
          ui.row({ key: entry.name, gap: 8, align: "center" }, [
            ui.text(entry.name, { size: 12, color: "text-base", mono: true, grow: 1, shrink: true, truncate: true }),
            ui.text(f.whole(entry.calls ?? 0), { size: 11, color: "text-weak", tabular: true }),
            ui.text((entry.failed ?? 0) > 0 ? f.t("tools.failed", { count: entry.failed }) : "", {
              size: 10,
              color: "status-danger",
            }),
          ]),
        );
      }
    }
    const children = [
      ui.text(f.t("section.tools"), { size: 11, weight: "semibold", color: "text-weak" }),
      ui.text(f.t("tools.calls", { calls: f.whole(calls), rate: f.decimal(rate, 1) }), { size: 11, color: "text-weaker" }),
    ];
    for (const row of rows) {
      children.push(row);
    }
    return ui.col({ w: "full", gap: 6 }, children);
  }

  function renderUsage(view, width) {
    const _ = usageChanged.Version() + clock.Version();
    usageWant();
    const ranges = ["today", "week", "month"];
    const tabs = [];
    for (const range of ranges) {
      tabs.push(
        ui.button({
          key: "gu-usage-" + range,
          text: f.t("range." + range),
          variant: usage.range === range ? "neutral" : "ghost",
          size: "small",
          pressed: usage.range === range,
          onPress: () => {
            usagePick(range);
          },
        }),
      );
    }
    const head = ui.row({ w: "full", gap: 8, align: "center" }, [
      ui.text(f.t("section.usage"), { size: 12, weight: "semibold", color: "text-weak", grow: 1 }),
      ui.row({ gap: 2 }, tabs),
    ]);
    const data = usage.data;
    if (data === undefined) {
      return ui.col({ gap: 8 }, [
        head,
        ui.text(usage.failed ? f.t("stats.error") : f.t("usage.loading"), { size: 12, color: "text-weak" }),
      ]);
    }
    // The year graph stands on its own: an empty range still shows it, as panel.tsx does.
    const heat = usageHeatmap(view, width);
    if ((data.steps ?? 0) === 0 && (data.prompts ?? 0) === 0 && heat === undefined) {
      return ui.col({ gap: 8 }, [head, ui.text(f.t("stats.empty"), { size: 12, color: "text-weak" })]);
    }
    const t = data.tokens ?? {};
    const fresh = (t.input ?? 0) + (t.output ?? 0) + (t.reasoning ?? 0);
    const subagents = data.subagents ?? 0;
    const tiles = ui.col({ gap: 10 }, [
      ui.row({ gap: 10 }, [
        usageTile(f.t("stat.prompts"), f.whole(data.prompts ?? 0)),
        usageTile(f.t("stat.steps"), f.whole(data.steps ?? 0)),
      ]),
      ui.row({ gap: 10 }, [
        usageTile(f.t("stat.tokens"), f.compact(fresh)),
        usageTile(
          f.t("stat.sessions"),
          f.whole(data.sessions ?? 0),
          subagents > 0 ? f.t("stat.subagents", { count: subagents }) : undefined,
        ),
      ]),
    ]);
    const children = [head, tiles];
    if (usage.range !== "today") {
      let note = f.t("stat.days", { count: data.activeDays ?? 0 });
      if ((data.streak ?? 0) > 1) {
        note += " · " + f.t("stat.streak", { count: data.streak });
      }
      children.push(ui.text(note, { size: 11, color: "text-weaker" }));
    }
    if (heat) {
      children.push(heat);
    }
    children.push(usageTokens(data));
    const models = usageModels(data);
    if (models) {
      children.push(models);
    }
    const tools = usageTools(data);
    if (tools) {
      children.push(tools);
    }
    return ui.col({ w: "full", gap: 14 }, children);
  }

  // -------------------------------------------------------------------------------------------------------------
  // The "Go usage" side panel (Desktop's UsagePanel): the Go windows with their pace, this session's statistics,
  // and the way to the report. A tab in the session's side region, opened with Ctrl+Alt+U as before.

  function panelSection(title, body) {
    return ui.col({ gap: 8 }, [ui.text(title, { size: 12, weight: "semibold", color: "text-weak" }), body]);
  }

  function renderPanel(view, props) {
    const entry = limits.want(props.directory ?? routedDir(), Limits.SLOW);
    const _ = limits.changed.Version() + clock.Version();
    const now = system.Now();
    let updated = undefined;
    if (entry.updatedAt !== undefined) {
      const ago = now - entry.updatedAt;
      updated = ago < 60_000 ? f.t("updated.now") : f.t("updated", { ago: model.duration(ago) });
    }
    const workspace = isTable(entry.info) ? entry.info.workspace : undefined;
    const usageURL = workspace ? workspace.usageURL : undefined;
    const workspaceLine = workspace
      ? ui.text(f.t("header.workspace", { name: workspace.name ?? workspace.id }), { size: 11, color: "text-weak", truncate: true })
      : undefined;
    const consoleButton = usageURL
      ? ui.iconButton({
          key: "gu-panel-console",
          icon: "outline-arrow-up-right",
          label: f.t("console"),
          help: f.t("console"),
          variant: "ghost",
          onPress: () => {
            system.OpenExternal(usageURL);
          },
        })
      : undefined;
    const children = [
      ui.row({ gap: 10, align: "center" }, [
        ui.icon("status", { color: "icon-base" }),
        ui.col({ gap: 1, grow: 1, shrink: true, minW: 0 }, [
          ui.text(f.t("panel.go"), { size: 14, weight: "semibold", color: "text-strong", truncate: true }),
          workspaceLine,
        ]),
        consoleButton,
        ui.iconButton({
          key: "gu-panel-refresh",
          icon: "refresh",
          label: f.t("refresh"),
          help: f.t("refresh"),
          variant: "ghost",
          disabled: entry.loading,
          onPress: async () => {
            const dir = props.directory ?? routedDir() ?? "";
            await Promise.all([limits.refresh(dir), claude.refresh(dir), gpt.refresh(dir)]);
          },
        }),
      ]),
      ui.divider(),
      panelSection(f.t("section.limits"), report.limitsView(entry, now, true)),
    ];
    const [claudeReading, claudeWindows] = claudeFor(props.directory ?? routedDir(), now);
    if (claudeReading) {
      children.push(ui.divider());
      children.push(panelSection(f.t("claude.title"), providerBody("claude", claudeReading, claudeWindows, now, display.Get().chip ?? "remaining")));
    }
    const [gptReading, gptWindows] = gptFor(props.directory ?? routedDir(), now);
    if (gptReading) {
      children.push(ui.divider());
      children.push(panelSection(f.t("gpt.title"), providerBody("gpt", gptReading, gptWindows, now, display.Get().chip ?? "remaining")));
    }
    children.push(ui.divider());
    children.push(renderUsage(view, props.width));
    if (props.sessionId) {
      // The statistics go in bare: the section's own heading is the card here, and a frame around them
      // only squeezed the rows until the values fell off the panel.
      const [sessionStats, turn] = statsFor(props.sessionId);
      const _ = statsStore.changed.Version();
      children.push(ui.divider());
      children.push(
        panelSection(
          f.t("section.session"),
          sessionStats ? statsContent(sessionStats, turn, false) : ui.shimmer(f.t("stats.title"), ROW_LABEL),
        ),
      );
    }
    children.push(ui.divider());
    children.push(
      ui.row({ gap: 8, wrap: true }, [
        ui.button({ key: "gu-panel-report", text: f.t("command.report"), variant: "neutral", size: "small", onPress: openReport }),
        ui.button({
          key: "gu-panel-details",
          text: f.t("chip.details"),
          variant: "ghost",
          size: "small",
          onPress: () => {
            commands.Run("usage.view");
          },
        }),
      ]),
    );
    if (updated !== undefined) {
      children.push(ui.text(updated, { size: 11, color: "text-weaker" }));
    }
    // The built-in panels' shape (sources/panel.luau): a full-height column holding one that grows
    // into the pane and scrolls its content, so a long report scrolls instead of being clipped.
    return ui.col({ key: "gu-panel", w: "full", h: "full" }, [
      ui.col({ key: "gu-panel-scroll", w: "full", grow: 1, minH: 0, scrollY: true }, [
        ui.col({ w: "full", pad: 16, gap: 18 }, children),
      ]),
    ]);
  }

  ctx.AddPanel({
    id: "usage",
    title: f.t("panel.go"),
    description: f.t("panel.description"),
    icon: "usage",
    // The New tab card is the menu item below, so the panel's own launcher would list it twice.
    launcher: false,
    // After Tasks (35), before Side chat (90) in the + / New tab list.
    order: 40,
    width: 420,
    mobile: { title: f.t("panel.go"), order: 46, kind: "drawer", icon: "usage" },
    render: renderPanel,
  });
  ctx.AddCommand({
    id: "open",
    title: f.t("command.open"),
    keywords: "opencode go usage limits quota panel uso limites cuota panel",
    bind: "mod+alt+u",
    requiresSession: true,
    run: () => {
      layout.TogglePanel("usage");
    },
  });

  // Title and the open command's shortcut, as the app's own New tab cards. The panel description
  // stays on the panel; a sentence on the card crowds out the shortcut.
  ctx.AddMenuItem({
    menu: "session.panel",
    id: "open",
    order: 40,
    title: f.t("panel.go"),
    icon: "usage",
    keybind: `${ctx.id}.open`,
    opened: (sessionId) => {
      return layout.PanelState("usage", sessionId) !== "closed";
    },
    run: () => {
      layout.OpenPanel("usage");
    },
  });
});
