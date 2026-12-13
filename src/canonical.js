// Canonical JSON: object keys sorted by UTF-16 code unit order, no whitespace.
// Used to hash events and payloads deterministically. Values that JSON cannot
// represent faithfully (undefined, functions, NaN, Infinity, bigint, symbols,
// non-plain objects) are rejected instead of silently dropped, and so are strings
// with unpaired surrogates (UTF-8 encoding would silently replace them, letting two
// different strings hash the same).

import { isWellFormed } from './util.js';

/**
 * @param {unknown} value
 * @returns {string}
 */
export function canonicalJson(value) {
  return encode(value, 0);
}

const MAX_DEPTH = 64;

function encode(value, depth) {
  if (depth > MAX_DEPTH) throw new TypeError('canonicalJson: nesting too deep');
  if (value === null) return 'null';
  switch (typeof value) {
    case 'string':
      if (!isWellFormed(value)) throw new TypeError('canonicalJson: string contains an unpaired surrogate');
      return JSON.stringify(value);
    case 'boolean':
      return value ? 'true' : 'false';
    case 'number':
      if (!Number.isFinite(value)) throw new TypeError('canonicalJson: non-finite number');
      return JSON.stringify(value);
    case 'object': {
      if (Array.isArray(value)) {
        return '[' + value.map((v) => encode(v, depth + 1)).join(',') + ']';
      }
      const proto = Object.getPrototypeOf(value);
      if (proto !== Object.prototype && proto !== null) {
        throw new TypeError('canonicalJson: only plain objects are allowed');
      }
      const keys = Object.keys(value).sort();
      const parts = [];
      for (const k of keys) {
        if (!isWellFormed(k)) throw new TypeError('canonicalJson: key contains an unpaired surrogate');
        const v = value[k];
        if (v === undefined) throw new TypeError(`canonicalJson: undefined value at key "${k}"`);
        parts.push(JSON.stringify(k) + ':' + encode(v, depth + 1));
      }
      return '{' + parts.join(',') + '}';
    }
    default:
      throw new TypeError(`canonicalJson: unsupported type ${typeof value}`);
  }
}

/** Deep-freeze-free structural clone through canonical JSON (drops nothing, rejects the unrepresentable). */
export function cloneJson(value) {
  return JSON.parse(canonicalJson(value));
}
