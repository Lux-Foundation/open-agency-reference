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

/** Convert any parseable date input to the canonical form; returns the input unchanged if unparseable. */
export function toCanonicalIso(v) {
  if (typeof v !== 'string' && !(v instanceof Date) && typeof v !== 'number') return v;
  if (typeof v === 'string') {
    // Date.parse silently rolls impossible dates over (Feb 30 -> Mar 2); refuse them instead.
    const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(v);
    if (!m) return v;
    const d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
    if (Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== `${m[1]}-${m[2]}-${m[3]}`) return v;
  }
  const t = v instanceof Date ? v.getTime() : typeof v === 'number' ? v : Date.parse(v);
  if (Number.isNaN(t)) return v;
  try { return new Date(t).toISOString(); } catch { return v; }
}
