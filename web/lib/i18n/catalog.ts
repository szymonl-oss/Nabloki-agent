// Interface texts as flat entries, for translating what is missing or changed in English.
// Pure: used by scripts/translate-messages.ts and its tests.
import { createHash } from "node:crypto";

type Tree = { [k: string]: unknown };
const isTree = (v: unknown): v is Tree => Boolean(v) && typeof v === "object" && !Array.isArray(v);

/** {a: {b: "x"}, c: ["y"]} → [["a.b", "x"], ["c.0", "y"]] (arrays keep their order by index). */
export function flatten(o: unknown, prefix = ""): [string, string][] {
  if (Array.isArray(o)) return o.flatMap((v, i) => flatten(v, `${prefix}${i}.`));
  if (isTree(o)) return Object.entries(o).flatMap(([k, v]) => flatten(v, `${prefix}${k}.`));
  return typeof o === "string" ? [[prefix.slice(0, -1), o]] : [];
}

/** Writes entries into a tree shaped like the English one (arrays where English has arrays). */
export function setPath(target: Tree, shape: unknown, key: string, value: string) {
  const parts = key.split(".");
  let node: Tree | unknown[] = target;
  let model: unknown = shape;
  parts.forEach((p, i) => {
    const last = i === parts.length - 1;
    const nextModel = Array.isArray(model) ? model[Number(p)] : isTree(model) ? model[p] : undefined;
    const slot = Array.isArray(node) ? Number(p) : p;
    if (last) {
      (node as Record<string | number, unknown>)[slot] = value;
      return;
    }
    const existing = (node as Record<string | number, unknown>)[slot];
    if (!existing || typeof existing !== "object") (node as Record<string | number, unknown>)[slot] = Array.isArray(nextModel) ? [...(nextModel as unknown[])] : {};
    node = (node as Record<string | number, Tree | unknown[]>)[slot];
    model = nextModel;
  });
}

export const fingerprint = (s: string) => createHash("sha256").update(s).digest("base64url").slice(0, 12);

/** {name}, {count, plural, …}: the names inside braces, sorted. */
export const placeholders = (s: string) => [...s.matchAll(/\{\s*(\w+)/g)].map((m) => m[1]).sort().join(",");
const balanced = (s: string) => {
  let depth = 0;
  for (const ch of s) {
    if (ch === "{") depth++;
    if (ch === "}" && --depth < 0) return false;
  }
  return depth === 0;
};

/** A translation is usable when it keeps every placeholder, the braces and the plural/select structure. */
export function validTranslation(english: string, translated: string) {
  if (!translated.trim()) return false;
  if (placeholders(english) !== placeholders(translated)) return false;
  if (!balanced(translated)) return false;
  for (const kw of ["plural", "select", "selectordinal"]) if (english.includes(`, ${kw},`) !== translated.includes(`, ${kw},`)) return false;
  if (/\bother\s*\{/.test(english) && !/\bother\s*\{/.test(translated)) return false;
  return true;
}

export type State = Record<string, Record<string, string>>;

/** What a language still needs: keys it doesn't have, and keys whose English changed since translated. */
export function todo(english: unknown, target: unknown, state: Record<string, string> = {}) {
  const have = new Map(flatten(target));
  return flatten(english).filter(([k, v]) => !have.has(k) || (state[k] !== undefined && state[k] !== fingerprint(v)));
}
