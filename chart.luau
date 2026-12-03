--!strict
-- Smooth area-line chart as an SVG string for `Images:FromSvg`: monotone curves, a soft gradient under the leading
-- series and a recessive grid. Ported from opencode-go-usage/src/chart.tsx. Axis labels and the per-bucket hover
-- tooltips are drawn by the report with native nodes, so the SVG carries no text (no font dependence).

local model = require("./reportmodel")

local M = {}

-- Drawn at the report's full width (the image stretches with `fit = "fill"`) and a taller plot, so
-- the line keeps its proportion instead of flattening into a strip.
M.WIDTH = 880
M.HEIGHT = 300
M.PAD_TOP = 8
M.PAD_BOTTOM = 8

-- A Theme:Resolve colour to an SVG colour and opacity, which every SVG renderer reads. Opaque
-- tokens come as "#RRGGBB", translucent ones as "#RRGGBBAA" or "rgba(r, g, b, a)".
local function split(color: string): (string, number)
	if string.sub(color, 1, 1) ~= "#" then
		local body = string.match(color, "^rgba?%((.*)%)$")
		if body then
			local parts = string.split(body, ",")
			local r = tonumber(parts[1] or "") or 0
			local g = tonumber(parts[2] or "") or 0
			local b = tonumber(parts[3] or "") or 0
			local a = tonumber(parts[4] or "") or 1
			return string.format("#%02x%02x%02x", math.floor(r + 0.5), math.floor(g + 0.5), math.floor(b + 0.5)), a
		end
	end
	local rgb = string.sub(color, 1, 7)
	local alpha = 1
	if #color >= 9 then
		alpha = (tonumber(string.sub(color, 8, 9), 16) or 255) / 255
	end
	return rgb, alpha
end

export type ChartSeries = { key: string, color: string, values: { number } }

-- Returns the SVG and the axis ticks (bottom to top) it drew gridlines for.
function M.svg(series: { ChartSeries }, count: number, gridColor: string): (string, { number }, number)
	local w, h = M.WIDTH, M.HEIGHT
	local plotH = h - M.PAD_TOP - M.PAD_BOTTOM
	local peak = 0
	for _, s in series do
		for _, v in s.values do
			peak = math.max(peak, v)
		end
	end
	local top, ticks = model.niceTicks(peak, 3)
	local function x(index: number): number
		if count <= 1 then
			return w / 2
		end
		return (index - 1) / (count - 1) * w
	end
	local function y(value: number): number
		return M.PAD_TOP + plotH - (value / top) * plotH
	end
	local out = {
		`<svg xmlns="http://www.w3.org/2000/svg" width="{w}" height="{h}" viewBox="0 0 {w} {h}">`,
	}
	local gridRgb, gridAlpha = split(gridColor)
	for _, tick in ticks do
		local ty = string.format("%.2f", y(tick))
		table.insert(out, `<line x1="0" x2="{w}" y1="{ty}" y2="{ty}" stroke="{gridRgb}" stroke-opacity="{gridAlpha}" stroke-width="1" stroke-dasharray="3 4"/>`)
	end
	local base = M.PAD_TOP + plotH
	local paths = {}
	for i, s in series do
		local points = {}
		for index = 1, count do
			table.insert(points, { x(index), y(s.values[index] or 0) })
		end
		paths[i] = { line = model.monotonePath(points), points = points, color = s.color }
	end
	local first = paths[1]
	if first and #first.points > 0 then
		local rgb, alpha = split(first.color)
		table.insert(out, `<defs><linearGradient id="g" x1="0" y1="0" x2="0" y2="1">`)
		table.insert(out, `<stop offset="0" stop-color="{rgb}" stop-opacity="{0.34 * alpha}"/>`)
		table.insert(out, `<stop offset="1" stop-color="{rgb}" stop-opacity="0"/></linearGradient></defs>`)
		local last = first.points[#first.points]
		local area = first.line
			.. string.format("L%.2f,%.2fL%.2f,%.2fZ", last[1], base, first.points[1][1], base)
		table.insert(out, `<path d="{area}" fill="url(#g)"/>`)
	end
	-- Smaller series drawn last so a thin line is never hidden under the leading one.
	for i = #paths, 1, -1 do
		local p = paths[i]
		local rgb, alpha = split(p.color)
		table.insert(out, `<path d="{p.line}" fill="none" stroke="{rgb}" stroke-opacity="{alpha}" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round"/>`)
	end
	table.insert(out, "</svg>")
	return table.concat(out), ticks, top
end

return M
