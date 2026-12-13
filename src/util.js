// Small shared helpers. No dependencies.

/** Identifiers: start with a letter or digit; letters, digits, . _ : - ; at most 64 chars.
 *  This excludes "__proto__" and other names that could reach Object.prototype. */
export const ID_RE = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,63}$/;

/** Own-property lookup: never returns inherited members such as `constructor` or `toString`. */
export function own(obj, key) {
  return typeof key === 'string' && Object.prototype.hasOwnProperty.call(obj, key) ? obj[key] : undefined;
}

/** True if the string contains no unpaired UTF-16 surrogates (which UTF-8 encoding would silently replace). */
export function isWellFormed(s) {
  return typeof s === 'string' && !/[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/.test(s);
}

/**
 * Fold text for comparison: compatibility normalisation (NFKC, which maps styled letters such as
 * mathematical bold to plain ones), removal of invisible "default ignorable" characters (zero-width
 * space, soft hyphen, joiners, ...), and lower-casing. Does not handle look-alike letters from
 * other scripts (e.g. Cyrillic "е" for Latin "e").
 */
export function foldText(s) {
  return s.normalize('NFKC').replace(/\p{Default_Ignorable_Code_Point}/gu, '').toLowerCase().normalize('NFKC');
}

/** Strict canonical timestamp: exactly YYYY-MM-DDTHH:MM:SS.sssZ and a real calendar instant. */
export function isCanonicalIso(v) {
  if (typeof v !== 'string' || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(v)) return false;
  const t = Date.parse(v);
  return !Number.isNaN(t) && new Date(t).toISOString() === v;
}

const ISO_INPUT_RE = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2})(?:\.(\d{1,3}))?)?(Z|[+-]\d{2}:\d{2})$/;

/**
 * Convert a date input to the canonical form. Accepted: Date objects, finite millisecond
 * numbers, and ISO-8601 strings WITH an explicit zone (Z or +hh:mm) whose fields are all in range.
 * Anything else (zone-less strings, free text, Feb 30, 24:00) is returned unchanged so that
 * validation refuses it, instead of being guessed at by the lenient Date parser.
 */
export function toCanonicalIso(v) {
  let t;
  if (v instanceof Date) t = v.getTime();
  else if (typeof v === 'number') t = v;
  else if (typeof v === 'string') {
    const m = ISO_INPUT_RE.exec(v);
    if (!m) return v;
    const [, y, mo, d, hh, mm, ss = '0'] = m;
    const day = new Date(Date.UTC(Number(y), Number(mo) - 1, Number(d)));
    if (Number.isNaN(day.getTime()) || day.toISOString().slice(0, 10) !== `${y}-${mo}-${d}`) return v;
    if (Number(hh) > 23 || Number(mm) > 59 || Number(ss) > 59) return v;
    t = Date.parse(v);
  } else return v;
  if (!Number.isFinite(t)) return v;
  try { return new Date(t).toISOString(); } catch { return v; }
}

/** Recursively freeze a JSON-like value. */
export function deepFreeze(v) {
  if (v && typeof v === 'object' && !Object.isFrozen(v)) {
    Object.freeze(v);
    for (const x of Object.values(v)) deepFreeze(x);
  }
  return v;
}
