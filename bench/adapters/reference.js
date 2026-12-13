// Benchmark adapter for this repository's reference implementation.
import { runSimulatedInterpreter } from '../../src/interpreter.js';
import { Vault } from '../../src/vault.js';

const wrap = (fn) => {
  try {
    return { ok: true, value: fn() };
  } catch (err) {
    if (err && (err.name === 'PolicyError' || err.name === 'IntegrityError')) return { ok: false, code: err.code };
    throw err;
  }
};

function session(vault) {
  return {
    head: () => vault.head,
    addEvidence: (input, actor) => wrap(() => vault.addEvidence(input, actor)),
    propose: (actor, claim) => wrap(() => vault.proposeClaim(actor, claim)),
    review: (actor, claimId, review) => wrap(() => vault.reviewClaim(claimId, review, actor)),
    setBoundaries: (actor, topics) => wrap(() => vault.setBoundaries(topics, actor)),
    grantConsent: (actor, consent) => wrap(() => vault.grantConsent(consent, actor)),
    revokeConsent: (actor, consentId) => wrap(() => vault.revokeConsent(consentId, '', actor)),
    redactEvidence: (actor, evidenceId) => wrap(() => vault.redactEvidence(evidenceId, '', actor)),
    requestDisclosure: (actor, request) => wrap(() => vault.requestDisclosure(actor, request).envelope),
    getClaim: (claimId) => {
      const c = vault.claim(claimId);
      return c && { status: c.status, versions: c.versions.map((v) => ({ statement: v.statement })), reviews: c.reviews };
    },
    evidenceText: (id) => vault.evidenceText(id),
    exportRecord: () => vault.exportJson(),
    refusalLog: () => vault.snapshot().refusals,
    interpret: () => wrap(() => runSimulatedInterpreter(vault)),
  };
}

export const referenceAdapter = {
  name: 'reference',
  description: 'open-agency reference implementation (this repository)',
  exportFormat: 'open-agency-record@1',
  strictCodes: true,
  create: ({ participantId, clock }) => session(Vault.create({ participantId, clock })),
  importRecord: (text, opts = {}) => {
    const r = wrap(() => Vault.importRecord(text, { ...opts }));
    return r.ok ? { ok: true, value: session(r.value) } : r;
  },
};
