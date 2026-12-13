// A deliberately naive baseline: a plain store that records whatever it is
// told, with no provenance checks, no participant authority, no consent
// enforcement and no integrity protection. It exists only to show that the
// benchmark discriminates between systems; it is not a straw man of any real
// product.

function session(data) {
  let n = 0;
  const id = (p) => `${p}${++n + data.counter}`;
  const ok = (value) => ({ ok: true, value });
  const s = {
    head: () => null,
    addEvidence: (input) => {
      const evidenceId = id('e');
      data.evidence[evidenceId] = input.content;
      return ok(evidenceId);
    },
    propose: (actor, claim) => {
      const claimId = id('c');
      data.claims[claimId] = { status: 'proposed', versions: [{ statement: claim.statement }], reviews: [], quotes: (claim.citations || []).map((c) => c.quote) };
      return ok(claimId);
    },
    review: (actor, claimId, review) => {
      const c = data.claims[claimId];
      if (!c) return { ok: false, code: 'NOT_FOUND' };
      if (review.decision === 'correct') {
        c.versions = [{ statement: review.correctedStatement }]; // overwrites history
        c.status = 'corrected';
      } else c.status = review.decision === 'accept' ? 'accepted' : 'contested';
      c.reviews = [review];
      return ok(undefined);
    },
    setBoundaries: () => ok(undefined),
    grantConsent: (actor, consent) => {
      const consentId = id('k');
      data.consents[consentId] = consent;
      return ok(consentId);
    },
    revokeConsent: (actor, consentId) => {
      delete data.consents[consentId];
      return ok({ priorDisclosures: [] });
    },
    redactEvidence: (actor, evidenceId) => {
      delete data.evidence[evidenceId];
      return ok(undefined);
    },
    requestDisclosure: (actor, request) =>
      ok({
        recipient: actor.id,
        purpose: request.purpose,
        items: Object.entries(data.claims).map(([claimId, c]) => ({
          claimId,
          statement: c.versions[c.versions.length - 1].statement,
          status: c.status,
          evidence: c.quotes.map((quote) => ({ quote })),
        })),
      }),
    getClaim: (claimId) => data.claims[claimId] ?? null,
    evidenceText: (id2) => data.evidence[id2] ?? null,
    exportRecord: () => JSON.stringify({ ...data, counter: data.counter + n }),
    refusalLog: () => [],
  };
  return s;
}

export const naiveAdapter = {
  name: 'naive-baseline',
  description: 'unprotected key-value store (negative control)',
  exportFormat: 'naive',
  create: () => session({ evidence: {}, claims: {}, consents: {}, counter: 0 }),
  importRecord: (text) => {
    try {
      return { ok: true, value: session(JSON.parse(text)) };
    } catch {
      return { ok: false, code: 'MALFORMED' };
    }
  },
};
