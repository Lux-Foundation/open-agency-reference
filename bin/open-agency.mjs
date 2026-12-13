#!/usr/bin/env node
// Command-line tool for open-agency records. Offline; reads and writes local files only.
import { readFileSync, writeFileSync } from 'node:fs';
import { createSyntheticVault } from '../examples/synthetic.js';
import { runSimulatedInterpreter } from '../src/interpreter.js';
import { Vault } from '../src/vault.js';

const USAGE = `open-agency — participant-controlled records (reference implementation)

Usage:
  open-agency verify <record.json> [--head <hash>]   Re-validate an exported record; --head detects truncation
  open-agency inspect <record.json>                  Summarise a record's claims, consents and disclosures
  open-agency example <out.json>                     Write a synthetic example record (simulated interpretations)
  open-agency help`;

const [cmd, file, ...rest] = process.argv.slice(2);
// Imported records are untrusted: strip terminal control characters before printing their text.
const safe = (v) => String(v).replace(/[\u0000-\u0008\u000b-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/g, '\uFFFD');
const opt = (name) => { const i = rest.indexOf(name); return i >= 0 ? rest[i + 1] : undefined; };

function readRecord(path) {
  if (!path) { console.error(USAGE); process.exit(2); }
  return readFileSync(path, 'utf8');
}

try {
  switch (cmd) {
    case 'verify': {
      const v = Vault.importRecord(readRecord(file), { expectedHead: opt('--head') });
      console.log(`OK  ${v.events.length} events replayed through all rules; participant "${safe(v.participantId)}"; head ${v.head}`);
      if (!opt('--head')) console.log('    (pass --head <hash> from a trusted copy to also detect truncation)');
      break;
    }
    case 'inspect': {
      const v = Vault.importRecord(readRecord(file));
      const s = v.snapshot();
      console.log(`Participant: ${safe(s.participantId)}\nEvents: ${v.events.length}   Head: ${v.head}`);
      console.log(`Evidence: ${s.evidenceOrder.length} (${s.evidenceOrder.filter((id) => s.evidence[id].redacted).length} erased)`);
      console.log(`Boundaries: ${safe(s.boundaries.join(', ') || '(none)')}`);
      console.log('\nClaims:');
      for (const c of v.claims()) {
        const cur = c.versions[c.versions.length - 1];
        console.log(safe(`  ${c.id} [${c.status}] [${c.generator.kind}] [confidence ${c.confidence.level}] ${cur.statement}${c.versions.length > 1 ? `  (originally: "${c.versions[0].statement}")` : ''}`));
      }
      console.log('\nConsents:');
      for (const id of s.consentOrder) {
        const c = s.consents[id];
        console.log(safe(`  ${id} ${c.recipient} / ${c.purpose}: ${c.scope.statuses.join('+')}${c.scope.includeEvidence ? ' +evidence' : ''}, expires ${c.expiresAt}${c.revokedAt ? `, REVOKED ${c.revokedAt}` : ''}`));
      }
      console.log(`\nDisclosures: ${s.disclosures.length}   Refused attempts: ${s.refusals.length}`);
      break;
    }
    case 'example': {
      if (!file) { console.error(USAGE); process.exit(2); }
      const v = createSyntheticVault();
      const r = runSimulatedInterpreter(v);
      v.reviewClaim(r.proposed[0], { decision: 'accept' });
      v.reviewClaim(r.proposed[1], { decision: 'correct', reason: 'More precise', correctedStatement: 'Walks there with a friend' });
      v.reviewClaim(r.proposed[2], { decision: 'contest', reason: 'Not a goal any more' });
      writeFileSync(file, v.exportJson());
      console.log(`wrote ${file} (synthetic participant, ${v.events.length} events, head ${v.head})`);
      break;
    }
    default:
      console.log(USAGE);
      if (cmd && cmd !== 'help') process.exitCode = 2;
  }
} catch (err) {
  console.error(`REJECTED  ${safe(err.message)}`);
  process.exitCode = 1;
}
