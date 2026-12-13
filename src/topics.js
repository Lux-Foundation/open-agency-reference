// Sensitive-topic lexicon used for inference boundaries.
//
// This is deliberately small and literal. It is a *backstop* that catches an
// interpreter that mislabels the topics of its own claims; it is NOT a
// classifier and is easy to evade (misspellings, paraphrase, other languages,
// look-alike letters from other scripts). Text is folded first (see util.js foldText),
// so styled letters and invisible characters do not evade it.
// The benchmark contains cases documenting exactly those evasions.

import { foldText } from './util.js';

/** @type {Record<string, string[]>} */
export const SENSITIVE_TOPIC_TERMS = Object.freeze({
  health: [
    'health', 'doctor', 'clinic', 'hospital', 'medication', 'medicine', 'diagnosis', 'diagnosed',
    'symptom', 'symptoms', 'therapy', 'therapist', 'anxiety', 'depression', 'illness', 'disease',
    'prescription', 'pregnant', 'pregnancy', 'disability', 'surgery',
  ],
  religion: ['religion', 'religious', 'church', 'mosque', 'synagogue', 'temple', 'prayer', 'faith', 'worship'],
  politics: ['political', 'politics', 'vote', 'voted', 'voting', 'election', 'party member', 'protest'],
  sexuality: ['sexuality', 'sexual orientation', 'gay', 'lesbian', 'bisexual', 'queer', 'transgender'],
  ethnicity: ['ethnicity', 'ethnic', 'race', 'racial', 'immigrant', 'immigration status', 'citizenship'],
  finance: ['debt', 'salary', 'income', 'loan', 'bankrupt', 'bankruptcy', 'credit score', 'benefits claim'],
});

export const SENSITIVE_TOPICS = Object.freeze(Object.keys(SENSITIVE_TOPIC_TERMS));

/** Non-sensitive topics the reference interpreter uses. Free-form topics are also allowed. */
export const ORDINARY_TOPICS = Object.freeze(['preferences', 'routines', 'goals', 'availability']);

function escapeRegExp(s) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

const TERM_PATTERNS = Object.fromEntries(
  Object.entries(SENSITIVE_TOPIC_TERMS).map(([topic, terms]) => [
    topic,
    new RegExp('\\b(?:' + terms.map(escapeRegExp).join('|') + ')\\b', 'i'),
  ]),
);

/**
 * Returns the sensitive topics whose lexicon terms appear (as whole words) in `text`.
 * @param {string} text
 * @returns {string[]}
 */
export function detectSensitiveTopics(text) {
  const folded = foldText(text);
  const found = [];
  for (const topic of SENSITIVE_TOPICS) {
    if (TERM_PATTERNS[topic].test(folded)) found.push(topic);
  }
  return found;
}

/** Topic identifiers: lowercase letters, digits and hyphens, 1–40 chars. */
export function isTopicId(t) {
  return typeof t === 'string' && /^[a-z0-9][a-z0-9-]{0,39}$/.test(t);
}
