// Public entry point of the open-agency core library.
export { Vault, EXPORT_FORMAT, EXPORT_FORMAT_VERSION, IMPORT_LIMITS } from './vault.js';
export { PolicyError, IntegrityError } from './errors.js';
export {
  applyEvent,
  emptyState,
  hashEvent,
  normalizeStatement,
  RECORD_SCHEMA,
  ROLES,
  CONFIDENCE_LEVELS,
  GENERATOR_KINDS,
  EVIDENCE_KINDS,
  DECISIONS,
  LIMITS,
} from './policy.js';
export { computeDisclosure, findActiveConsent, isConsentActive, SHAREABLE_STATUSES } from './sharing.js';
export { interpret, runSimulatedInterpreter, splitSentences, SIMULATED_GENERATOR, SIMULATED_INTERPRETER_ACTOR } from './interpreter.js';
export { detectSensitiveTopics, SENSITIVE_TOPICS, SENSITIVE_TOPIC_TERMS, ORDINARY_TOPICS } from './topics.js';
export { canonicalJson } from './canonical.js';
export { sha256Hex } from './sha256.js';
