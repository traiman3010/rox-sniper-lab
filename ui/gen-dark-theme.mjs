// Dark mode (owner, 14 Dec 2026: "แสบตามาก").
// Rewrites every literal color in the app stylesheets to a theme variable and writes
// src/theme-colors.css with its light value (identical to the original) and a dark value.
// The cascade is untouched: only values change, so light mode renders exactly as before.
// Safe to rerun after adding new CSS: existing variables keep their names.
//   node gen-dark-theme.mjs
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const src = path.join(path.dirname(fileURLToPath(import.meta.url)), "src");
const FILES = ["style.css", "workbench.css", "features.css"];
const OUT = path.join(src, "theme-colors.css");

// ---- color helpers ---------------------------------------------------------
const NAMED = { white: [255, 255, 255, 1], black: [0, 0, 0, 1] };
function parse(c) {
  c = c.trim().toLowerCase();
  if (NAMED[c]) return NAMED[c];
  let m = /^#([0-9a-f]{3,8})$/.exec(c);
  if (m) {
    let h = m[1];
    if (h.length <= 4) h = [...h].map((x) => x + x).join("");
    const n = (i) => parseInt(h.slice(i, i + 2), 16);
    return [n(0), n(2), n(4), h.length === 8 ? n(6) / 255 : 1];
  }
  m = /^rgba?\(([^)]*)\)$/.exec(c);
  if (m) {
    const p = m[1].split(/[\s,/]+/).filter(Boolean);
    const a = p[3] === undefined ? 1 : p[3].endsWith("%") ? parseFloat(p[3]) / 100 : +p[3];
    return [+p[0], +p[1], +p[2], a];
  }
  throw Error(`ไม่รู้จักสี ${c}`);
}
function toHsl([r, g, b]) {
  (r /= 255), (g /= 255), (b /= 255);
  const max = Math.max(r, g, b), min = Math.min(r, g, b), l = (max + min) / 2;
  if (max === min) return [0, 0, l];
  const d = max - min, s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  const h = max === r ? (g - b) / d + (g < b ? 6 : 0) : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return [h * 60, s, l];
}
function fromHsl(h, s, l) {
  const k = (n) => (n + h / 30) % 12, a = s * Math.min(l, 1 - l);
  const f = (n) => l - a * Math.max(-1, Math.min(k(n) - 3, 9 - k(n), 1));
  return [f(0), f(8), f(4)].map((v) => Math.round(v * 255));
}
const fmt = ([r, g, b], a) => (a >= 1 ? `rgb(${r} ${g} ${b})` : `rgb(${r} ${g} ${b} / ${+a.toFixed(3)})`);

// Surfaces and lines: light -> dark navy, keeping the hue tint. Strong colors (buttons,
// badges) stay; their white text keeps reading.
function darkSurface(rgba) {
  const [h, s, l] = toHsl(rgba);
  if (l <= 0.55) return fmt(rgba, rgba[3]);
  return fmt(fromHsl(h || 218, Math.min(s, 0.35) * 0.8 + 0.12, 0.12 + (1 - l) * 0.6), rgba[3]);
}
// Text: dark ink -> light ink; light text (white on a button) stays.
function darkText(rgba) {
  const [h, s, l] = toHsl(rgba);
  if (l >= 0.55) return fmt(rgba, rgba[3]);
  return fmt(fromHsl(h, Math.min(s, 0.7), 0.9 - l * 0.55), rgba[3]);
}
// Shadows stay dark; white inner highlights almost vanish.
function darkShadow(rgba) {
  const [, , l] = toHsl(rgba);
  if (l > 0.8) return fmt([255, 255, 255], Math.min(rgba[3], 1) * 0.04);
  return fmt([0, 0, 0], Math.min(0.6, rgba[3] * 2.5));
}
const KINDS = {
  shadow: { test: (p) => /shadow/.test(p), map: darkShadow },
  text: { test: (p) => ["color", "caret-color", "fill", "stroke", "-webkit-text-fill-color", "text-decoration-color"].includes(p), map: darkText },
  surface: { test: () => true, map: darkSurface },
};

// ---- rewrite ---------------------------------------------------------------
const vars = new Map(); // key -> { name, light, dark }
if (fs.existsSync(OUT))
  for (const m of fs.readFileSync(OUT, "utf8").matchAll(/(--tc-[a-z]+-\d+): ([^;]+);\s*\/\* (\S+) \*\//g))
    vars.set(m[3], { name: m[1], light: m[2], dark: null });
const counters = {};
for (const v of vars.values()) {
  const [, kind, n] = /--tc-([a-z]+)-(\d+)/.exec(v.name);
  counters[kind] = Math.max(counters[kind] ?? 0, +n);
}
const COLOR = /#[0-9a-fA-F]{3,8}\b|rgba?\([^)]*\)|\b(?:white|black)\b/g;
let replaced = 0;
for (const file of FILES) {
  const p = path.join(src, file);
  const css = fs.readFileSync(p, "utf8");
  // Declarations only (prop: value; or prop: value}), never selectors such as a:hover {.
  const out = css.replace(/([{;\s])([a-z-]+)(\s*:\s*)([^;{}]+)(?=[;}])/g, (all, pre, prop, colon, value) => {
    if (prop.startsWith("--") || !COLOR.test(value)) return all;
    COLOR.lastIndex = 0;
    const kind = Object.entries(KINDS).find(([, k]) => k.test(prop))[0];
    const v = value.replace(COLOR, (c) => {
      const key = `${kind}:${c.toLowerCase().replace(/\s+/g, "_")}`;
      let e = vars.get(key);
      if (!e) {
        counters[kind] = (counters[kind] ?? 0) + 1;
        e = { name: `--tc-${kind}-${counters[kind]}`, light: c, dark: null };
        vars.set(key, e);
      }
      replaced++;
      return `var(${e.name})`;
    });
    return pre + prop + colon + v;
  });
  fs.writeFileSync(p, out);
}
const entries = [...vars.entries()].map(([key, e]) => {
  const kind = key.slice(0, key.indexOf(":"));
  return { ...e, key, dark: KINDS[kind].map(parse(e.light)) };
});
fs.writeFileSync(
  OUT,
  `/* Generated by gen-dark-theme.mjs: literal colors of ${FILES.join(", ")}.\n` +
    ` * Light = original value. Dark = derived (surface / text / shadow rules in the script). */\n` +
    `:root {\n${entries.map((e) => `  ${e.name}: ${e.light}; /* ${e.key} */`).join("\n")}\n}\n` +
    `:root[data-theme="dark"] {\n${entries.map((e) => `  ${e.name}: ${e.dark};`).join("\n")}\n}\n`,
);
console.log(JSON.stringify({ replaced, variables: entries.length }));
