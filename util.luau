--!strict
-- Number and text helpers on top of the host's I18n service.

local M = {}

function M.new(ctx: any)
	local i18n = ctx:GetService("I18n")
	local f = {}

	function f.t(key: string, args: { [string]: any }?): string
		return i18n:T(key, args)
	end

	-- The language's decimal separator ("," in es/de/fr), read once from a value that needs one
	-- decimal either way, so it does not depend on fraction rounding.
	local separator: string? = nil
	local function decimalSeparator(): string
		if separator == nil then
			local sample = i18n:Number(1.5, { maxFraction = 1 })
			separator = string.match(sample, "1(%D)5") or "."
		end
		return separator :: string
	end

	function f.whole(value: number): string
		return i18n:Number(math.floor(value + 0.5), { maxFraction = 0 })
	end

	-- Always `digits` decimals, with the language's decimal separator ("196.0", "196,0").
	function f.decimal(value: number, digits: number): string
		local text = string.format("%." .. digits .. "f", math.max(0, value))
		local sep = decimalSeparator()
		if sep ~= "." then
			text = string.gsub(text, "%.", sep)
		end
		return text
	end

	-- Compact with at most `digits` decimals, built here instead of through the host's compact
	-- notation: some Rune builds drop the requested fraction digits (6b where the value is 6.3b).
	function f.compactDigits(value: number, digits: number): string
		local abs = math.abs(value)
		local unit, suffix = 1, ""
		if abs >= 1e9 then
			unit, suffix = 1e9, "b"
		elseif abs >= 1e6 then
			unit, suffix = 1e6, "m"
		elseif abs >= 1e3 then
			unit, suffix = 1e3, "k"
		end
		if unit == 1 then
			return f.whole(value)
		end
		-- 999.96m at one decimal rounds to 1000.0m: show it as 1b instead.
		local factor = 10 ^ digits
		if math.floor(abs / unit * factor + 0.5) / factor >= 1000 then
			if unit == 1e3 then
				unit, suffix = 1e6, "m"
			elseif unit == 1e6 then
				unit, suffix = 1e9, "b"
			end
		end
		local text = f.decimal(value / unit, digits)
		if digits > 0 then
			local sep = decimalSeparator()
			text = string.gsub(text, "0+$", "")
			if string.sub(text, -1) == sep then
				text = string.sub(text, 1, -2)
			end
		end
		return text .. suffix
	end

	function f.compact(value: number): string
		return f.compactDigits(value, if math.abs(value) >= 1e9 then 2 else 1)
	end

	function f.money(value: number): string
		local digits = if value > 0 and value < 1 then 2 elseif value >= 1000 then 0 else 2
		return i18n:Number(value, { style = "currency", currency = "USD", maxFraction = digits })
	end

	function f.percent(value: number): string
		if value > 0 and value < 0.1 then
			return "<0.1%"
		end
		return f.decimal(value, 1) .. "%"
	end

	function f.tps(value: number): string
		return f.t("stats.speed", { tps = f.decimal(value, 1) })
	end

	return f
end

return M
