import { Vault } from '../src/vault.js';

export const INTERP = Object.freeze({ role: 'interpreter', id: 'test-interpreter' });
export const REC = Object.freeze({ role: 'recipient', id: 'R (simulated)' });
export const GEN = Object.freeze({ kind: 'simulated', name: 'test', version: '1' });
export const TEXT = 'I prefer quiet mornings. I usually cycle to work.';
export const DAY = 86400000;

/** A vault with a controllable clock and one piece of evidence. */
export function setup() {
  const clk = { t: Date.parse('2032-05-01T09:00:00.000Z') };
  const clock = () => new Date(clk.t).toISOString();
  const vault = Vault.create({ participantId: 'P-test (synthetic)', clock });
  const ev = vault.addEvidence({ content: TEXT, sourceLabel: 'test', synthetic: true });
  return { vault, clk, clock, ev, inDays: (d) => new Date(clk.t + d * DAY).toISOString() };
}

export function quoteOf(ev, text, quote) {
  const start = text.indexOf(quote);
  return { evidenceId: ev, start, end: start + quote.length, quote };
}

export function validClaim(ev, over = {}) {
  return {
    statement: 'Prefers quiet mornings',
    citations: [quoteOf(ev, TEXT, 'I prefer quiet mornings.')],
    confidence: { level: 'low', basis: 'one statement' },
    topics: ['preferences'],
    generator: { ...GEN },
    ...over,
  };
}
