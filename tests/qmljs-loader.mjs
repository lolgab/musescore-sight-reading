// Loads QML JavaScript resource files (".pragma library" + ".import") into Node
// so the pure logic of the plugin can be unit tested without MuseScore.
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
export const LIB_DIR = path.resolve(here, "../src/SightReadingTrainer/lib");

const cache = new Map();

/**
 * Load a QML JS library and return its global scope (all top-level
 * functions and vars). `.import "x.js" as X` lines are resolved recursively.
 * Optional `globals` are injected (e.g. a seeded Math.random).
 */
export function loadQmlJs(file, globals = {}) {
  const abs = path.isAbsolute(file) ? file : path.join(LIB_DIR, file);
  const key = abs + JSON.stringify(Object.keys(globals));
  if (cache.has(key) && Object.keys(globals).length === 0) return cache.get(key);

  const src = fs.readFileSync(abs, "utf8");
  const context = { console, ...globals };
  const lines = src.split("\n").map((line) => {
    const pragma = line.match(/^\s*\.pragma\s+library\s*$/);
    if (pragma) return "";
    const imp = line.match(/^\s*\.import\s+"([^"]+)"\s+as\s+(\w+)\s*;?\s*$/);
    if (imp) {
      context[imp[2]] = loadQmlJs(path.join(path.dirname(abs), imp[1]), globals);
      return "";
    }
    return line;
  });
  vm.createContext(context);
  vm.runInContext(lines.join("\n"), context, { filename: abs });
  if (Object.keys(globals).length === 0) cache.set(key, context);
  return context;
}

/** Deterministic PRNG (mulberry32) returning a Math-like object. */
export function seededMath(seed) {
  let a = seed >>> 0;
  const random = () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  return random;
}
