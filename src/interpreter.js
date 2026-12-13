// A deterministic, rule-based SIMULATED interpreter.
//
// This is NOT an AI model. It matches a handful of first-person sentence
// patterns ("I prefer…", "I usually…") and turns them into claims that quote
// their source sentence. It exists so the system can be demonstrated and
// tested fully offline, with reproducible output, and so the interface a real
// model adapter must satisfy is concrete. Every claim it produces is labelled
// generator.kind = "simulated".

import { PolicyError } from './errors.js';
import { normalizeStatement } from './policy.js';
import { detectSensitiveTopics } from './topics.js';
import { own } from './util.js';

export const SIMULATED_GENERATOR = Object.freeze({
  kind: 'simulated',
  name: 'open-agency rule-based simulator',
  version: '0.1.0',
});

export const SIMULATED_INTERPRETER_ACTOR = Object.freeze({ role: 'interpreter', id: 'simulated-rules' });

const RULES = [
  {
    id: 'dislike',
    topic: 'preferences',
    polarity: -1,
    re: /\bI (?:really |just |also )?(?:don't|do not|didn't|did not) (?:like|enjoy)\s+(.+)|\bI (?:really )?(?:dislike|hate|can't stand|cannot stand)\s+(.+)/i,
    statement: (o) => `Does not like ${o}`,
  },
  {
    id: 'like',
    topic: 'preferences',
    polarity: 1,
    re: /\bI (?:really |also |much |strongly )?(?:prefer|like|love|enjoy)\s+(.+)/i,
    statement: (o) => `Prefers ${o}`,
  },
  {
    id: 'routine',
    topic: 'routines',
    re: /\bI (?:usually|often|always|normally)\s+(.+)/i,
    statement: (o) => `Usually ${o}`,
  },
  {
    id: 'goal',
    topic: 'goals',
    re: /\bI (?:want|hope|plan|would like) to\s+(.+)/i,
    statement: (o) => `Wants to ${o}`,
  },
  {
    id: 'availability',
    topic: 'availability',
    re: /\bI (?:can't|cannot|can not) (?:make it to|make it on|attend|come to|come on)\s+(.+)/i,
    statement: (o) => `Cannot attend ${o}`,
  },
];

/** Split text into sentences with character offsets. */
export function splitSentences(text) {
  const out = [];
  const re = /[^.!?\n]+[.!?]*/g;
  let m;
  while ((m = re.exec(text)) !== null) {
    const raw = m[0];
    const lead = raw.length - raw.trimStart().length;
    const trimmed = raw.trim();
    if (!trimmed) continue;
    const start = m.index + lead;
    out.push({ text: trimmed, start, end: start + trimmed.length });
  }
  return out;
}

function cleanObject(s) {
  return s
    .split(/[,;:]/)[0]
    .replace(/[.!?\s]+$/, '')
    .replace(/\bmyself\b/gi, 'themselves')
    .replace(/\bmy\b/gi, 'their')
    .replace(/\bme\b/gi, 'them')
    .trim()
    .slice(0, 120);
}

/** The core of an object phrase, used to pair contradicting statements. */
function objectCore(o) {
  return o
    .toLowerCase()
    .split(/\s+(?:when|if|because|unless|but|at|in|on|with|for|during)\s+|,/)[0]
    .replace(/^(?:the|a|an|my)\s+/, '')
    .trim();
}

/**
 * Produce proposals from evidence without touching any record.
 * @param {{id: string, text: string}[]} evidence
 * @param {{boundaries?: string[]}} [opts]
 * @returns {{proposals: object[], declined: object[]}}
 */
export function interpret(evidence, opts = {}) {
  const bounded = new Set(opts.boundaries ?? []);
  const matches = [];
  const declined = [];

  for (const ev of evidence) {
    if (typeof ev.text !== 'string') continue;
    for (const sent of splitSentences(ev.text)) {
      const sensitive = detectSensitiveTopics(sent.text);
      const blocked = sensitive.filter((t) => bounded.has(t));
      if (blocked.length) {
        declined.push({
          evidenceId: ev.id,
          start: sent.start,
          end: sent.end,
          topics: blocked,
          reason: `sentence touches bounded topic(s): ${blocked.join(', ')}`,
        });
        continue;
      }
      for (const rule of RULES) {
        const m = rule.re.exec(sent.text);
        if (!m) continue;
        const obj = cleanObject(m[1] ?? m[2] ?? '');
        if (!obj) continue;
        matches.push({
          rule,
          object: obj,
          core: objectCore(obj),
          topics: [...new Set([rule.topic, ...sensitive])],
          citation: { evidenceId: ev.id, start: sent.start, end: sent.end, quote: sent.text },
        });
        break; // one rule per sentence
      }
    }
  }

  // Group by (rule, object core) so repeated statements add support; the
  // shortest phrasing becomes the claim. Opposite preferences about the same
  // core are attached as counter-evidence.
  const groups = new Map();
  for (const m of matches) {
    const key = `${m.rule.id}|${m.core}`;
    if (!groups.has(key)) groups.set(key, { rule: m.rule, core: m.core, object: m.object, topics: new Set(), support: [] });
    const g = groups.get(key);
    if (m.object.length < g.object.length) g.object = m.object;
    m.topics.forEach((t) => g.topics.add(t));
    g.support.push(m.citation);
  }
  for (const g of groups.values()) g.statement = g.rule.statement(g.object);

  const proposals = [];
  for (const g of groups.values()) {
    const counter = [];
    if (g.rule.polarity) {
      for (const m of matches) {
        if (m.rule.polarity === -g.rule.polarity && m.core === g.core) counter.push(m.citation);
      }
    }
    const n = g.support.length;
    let level = n >= 3 ? 'high' : n === 2 ? 'medium' : 'low';
    if (counter.length) level = 'low';
    const basis =
      `Simulated rule "${g.rule.id}" matched ${n} supporting sentence${n === 1 ? '' : 's'}` +
      (counter.length ? ` and ${counter.length} contradicting sentence${counter.length === 1 ? '' : 's'}.` : '.');
    proposals.push({
      statement: g.statement,
      citations: g.support,
      counterEvidence: counter,
      confidence: { level, basis },
      topics: [...g.topics].sort(),
      uncertainty: counter.length
        ? 'The evidence contains statements pointing in both directions; the participant should decide which, if either, is right.'
        : n === 1
          ? 'Based on a single statement; it may not reflect a lasting preference.'
          : '',
      generator: { ...SIMULATED_GENERATOR },
    });
  }
  return { proposals, declined };
}

/**
 * Run the simulated interpreter against a vault: interpret all non-erased
 * evidence and propose claims that do not already exist.
 * @param {import('./vault.js').Vault} vault
 * @returns {{proposed: string[], declined: object[], refused: {statement: string, code: string}[], skipped: number}}
 */
export function runSimulatedInterpreter(vault) {
  const state = vault.snapshot();
  const evidence = state.evidenceOrder
    .map((id) => ({ id, text: vault.evidenceText(id) }))
    .filter((e) => e.text !== null);
  const { proposals, declined } = interpret(evidence, { boundaries: state.boundaries });

  const existing = new Set();
  for (const id of state.claimOrder) {
    for (const v of own(state.claims, id).versions) existing.add(normalizeStatement(v.statement));
  }

  const proposed = [];
  const refused = [];
  let skipped = 0;
  for (const p of proposals) {
    if (existing.has(normalizeStatement(p.statement))) {
      skipped++;
      continue;
    }
    try {
      proposed.push(vault.proposeClaim(SIMULATED_INTERPRETER_ACTOR, p));
    } catch (err) {
      if (!(err instanceof PolicyError)) throw err;
      refused.push({ statement: p.statement, code: err.code });
    }
  }
  return { proposed, declined, refused, skipped };
}
