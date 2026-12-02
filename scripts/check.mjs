// Static checks for the standalone Usage plugin: manifest, entry point and i18n coverage.
// Upstream Rune has no automated tests; this script only guards the packaging of this repo.
import { readFileSync, readdirSync, existsSync } from "node:fs";
import { join } from "node:path";

const root = new URL("..", import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1");
const fail = [];
const manifest = readFileSync(join(root, "plugin.toml"), "utf8");
for (const field of ["id = ", "name = ", "version = ", "contract = ", "description = "]) {
  if (!manifest.includes(field)) fail.push(`plugin.toml is missing ${field.trim()}`);
}
if (!existsSync(join(root, "init.luau"))) fail.push("init.luau is missing");

const used = new Set();
for (const file of readdirSync(root).filter((f) => f.endsWith(".luau"))) {
  const src = readFileSync(join(root, file), "utf8");
  for (const match of src.matchAll(/I18n:T\("([^"]+)"/g)) used.add(match[1]);
}
// Keys selected at runtime in view.luau (sharing labels) and limits.luau (callout notes).
for (const key of [
  "usage.budget.you",
  "usage.budget.youEach",
  "usage.budget.everyone",
  "usage.budget.everyoneEach",
  "usage.budget.group",
  "usage.budget.groupEach",
]) used.add(key);

for (const locale of ["en", "es"]) {
  const path = join(root, "locales", `${locale}.json`);
  if (!existsSync(path)) {
    fail.push(`locales/${locale}.json is missing`);
    continue;
  }
  const strings = JSON.parse(readFileSync(path, "utf8"));
  for (const key of [...used].sort()) {
    // Plural groups are stored as <key>.one / <key>.other / <key>.many.
    const plural = ["one", "other", "many", "few", "zero"].some((n) => `${key}.${n}` in strings);
    if (!(key in strings) && !plural) fail.push(`${locale}: missing ${key}`);
  }
}

if (fail.length) {
  console.error(fail.join("\n"));
  process.exit(1);
}
console.log(`OK: manifest, entry point and ${used.size} i18n keys in en + es`);
