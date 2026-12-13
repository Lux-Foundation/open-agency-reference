// Browser demonstration of the open-agency core library.
// All rendering uses textContent / DOM nodes; no HTML strings are built from data.

import { DEFAULT_BOUNDARIES, SYNTHETIC_RECIPIENTS, createSyntheticVault } from '../examples/synthetic.js';
import { runSimulatedInterpreter } from '../src/interpreter.js';
import { SENSITIVE_TOPICS } from '../src/topics.js';
import { Vault } from '../src/vault.js';

const STORAGE_KEY = 'open-agency-demo-record@1';
const NOTES_KEY = 'open-agency-demo-interpreter-notes@1';
const DAY = 86400000;

let vault;
let filter = 'all';
let lastInterpreterRun = null;
const $ = (sel) => document.querySelector(sel);

/** Tiny DOM builder: h('p', {class: 'x'}, 'text', child) */
function h(tag, attrs = {}, ...children) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v === false || v === null || v === undefined) continue;
    if (k === 'class') el.className = v;
    else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (v === true) el.setAttribute(k, '');
    else el.setAttribute(k, String(v));
  }
  for (const c of children.flat()) {
    if (c === null || c === undefined || c === false) continue;
    el.append(c instanceof Node ? c : document.createTextNode(String(c)));
  }
  return el;
}

function announce(msg, kind = 'ok') {
  const s = $('#status');
  s.className = `status ${kind}`;
  s.textContent = msg;
}

/** A DOM id derived from a record id; record ids come from imported files, so sanitise them. */
function domId(prefix, id) {
  // Injective: every character other than letters, digits and "-" becomes _XXXX (hex code unit).
  return `x-${prefix}-${String(id).replace(/[^A-Za-z0-9-]/g, (ch) => `_${ch.charCodeAt(0).toString(16).padStart(4, '0')}`)}`;
}

function fmt(iso) {
  return iso ? iso.replace('T', ' ').slice(0, 16) : '';
}

// ------------------------------------------------------------ persistence

function save() {
  try {
    localStorage.setItem(STORAGE_KEY, vault.exportJson());
    if (lastInterpreterRun) localStorage.setItem(NOTES_KEY, JSON.stringify(lastInterpreterRun));
  } catch {
    announce('Could not save to local storage; changes will be lost when the page closes.', 'warn');
  }
}

function load() {
  const saved = (() => { try { return localStorage.getItem(STORAGE_KEY); } catch { return null; } })();
  if (saved) {
    try {
      vault = Vault.importRecord(saved);
      try { lastInterpreterRun = JSON.parse(localStorage.getItem(NOTES_KEY) || 'null'); } catch { lastInterpreterRun = null; }
      return;
    } catch (err) {
      announce(`The saved record failed verification (${err.code}) and was not loaded. A fresh synthetic record was created.`, 'error');
    }
  }
  vault = createSyntheticVault();
  lastInterpreterRun = null;
  save();
}

/** Run an action, report policy refusals to the user, then persist and re-render. */
function act(fn, okMessage) {
  const active = document.activeElement;
  const key = active && active.dataset ? active.dataset.key : undefined;
  const card = active && active.closest ? active.closest('[data-card]') : null;
  const cardKey = card ? card.dataset.card : undefined;
  const restoreFocus = () => {
    const el = (key && document.querySelector(`[data-key="${CSS.escape(key)}"]`)) || (cardKey && document.querySelector(`[data-card="${CSS.escape(cardKey)}"]`));
    if (el) el.focus();
  };
  try {
    const r = fn();
    save();
    render();
    restoreFocus();
    if (okMessage) announce(typeof okMessage === 'function' ? okMessage(r) : okMessage);
    return r;
  } catch (err) {
    if (err && (err.name === 'PolicyError' || err.name === 'IntegrityError')) {
      save();
      render();
      restoreFocus();
      announce(`Refused — ${err.message}`, 'error');
      return undefined;
    }
    throw err;
  }
}

// -------------------------------------------------------------- rendering

function render() {
  renderEvidence();
  renderClaims();
  renderBoundaries();
  renderConsents();
  renderRecipients();
  renderLog();
}

function renderEvidence() {
  const s = vault.snapshot();
  const list = $('#evidence-list');
  list.replaceChildren(
    ...s.evidenceOrder.map((id) => {
      const ev = s.evidence[id];
      const text = vault.evidenceText(id);
      return h('article', { class: 'card', 'aria-labelledby': domId('ev', id), 'data-card': `ev:${id}`, tabindex: '-1' },
        h('h3', { id: domId('ev', id) }, ev.source.label, ' ', h('span', { class: 'muted' }, `(${id})`)),
        h('p', { class: 'meta' },
          h('span', { class: 'tag' }, ev.kind),
          ev.source.synthetic ? h('span', { class: 'tag synthetic' }, 'synthetic') : h('span', { class: 'tag warn' }, 'not marked synthetic'),
          ` captured ${fmt(ev.capturedAt)}`),
        text === null
          ? h('p', { class: 'erased' }, `Text erased on ${fmt(ev.redactedAt)}. Hash kept for history: ${ev.contentHash.slice(0, 16)}…`)
          : h('blockquote', {}, text),
        text === null ? null : h('button', {
          type: 'button', class: 'danger small', 'data-key': `erase:${id}`,
          onclick: () => {
            if (!confirm(`Erase the text of ${id}? Claims that quoted it stay in the history but lose their quote. Copies already shared with recipients cannot be recalled.`)) return;
            act(() => vault.redactEvidence(id, 'erased by participant in demo'), (r) =>
              r.priorDisclosures.length
                ? `Erased ${id}. Note: its quotes were already disclosed ${r.priorDisclosures.length} time(s); those copies cannot be recalled.`
                : `Erased the text of ${id}.`);
          },
        }, 'Erase text'),
      );
    }),
  );
}

function statusLabel(status) {
  return { proposed: 'Needs review', accepted: 'Accepted', contested: 'Contested', corrected: 'Corrected' }[status] ?? status;
}

function provenanceBadge(c) {
  const g = c.generator;
  if (g.kind === 'simulated') return h('span', { class: 'badge simulated', title: `${g.name} ${g.version}` }, 'Demonstration interpreter: rule-based simulation, not AI');
  if (g.kind === 'model') return h('span', { class: 'badge model' }, `Model output — ${g.name} ${g.version}`);
  return h('span', { class: 'badge participant' }, 'Written by participant');
}

function citationList(cits, label) {
  const s = vault.snapshot();
  return h('div', { class: 'citations' },
    h('h4', {}, label),
    label === 'Supporting evidence' ? h('p', { class: 'muted small' }, 'Quoted exactly from the evidence. The quote is checked to exist, not to prove the statement.') : null,
    h('ul', {}, ...cits.map((c) => {
      const ev = s.evidence[c.evidenceId];
      const src = ev ? ev.source.label : c.evidenceId;
      if (c.erased) return h('li', { class: 'erased' }, `[quote erased] — ${src} (${c.evidenceId})`);
      const full = vault.evidenceText(c.evidenceId);
      return h('li', {},
        h('q', {}, c.quote), ` — ${src} `,
        h('details', { class: 'context' },
          h('summary', {}, 'show in context'),
          h('p', {}, full.slice(0, c.start), h('mark', {}, full.slice(c.start, c.end)), full.slice(c.end))));
    })));
}

function reviewControls(c) {
  const wrap = h('div', { class: 'actions' });
  const formArea = h('div', { class: 'review-form' });
  const reasonForm = (decision) => {
    const rid = domId(`reason-${decision}`, c.id);
    const sid = domId('corrected', c.id);
    const reasonEl = h('textarea', { id: rid, required: true, maxlength: 1000, rows: 2 });
    const statementEl = decision === 'correct' ? h('input', { id: sid, required: true, maxlength: 500, value: c.versions[c.versions.length - 1].statement }) : null;
    const form = h('form', {
      onsubmit: (e) => {
        e.preventDefault();
        act(() => vault.reviewClaim(c.id, { decision, reason: reasonEl.value, correctedStatement: statementEl ? statementEl.value : undefined }),
          decision === 'correct' ? 'Correction saved; the original is kept in the history.' : 'Claim contested; the interpreter may not re-assert it.');
      },
    },
    statementEl ? [h('label', { for: sid }, 'Corrected statement'), statementEl] : null,
    h('label', { for: rid }, decision === 'correct' ? 'Your context or reason (kept in the history; shared with the claim if you consent)' : 'Why is this wrong? (kept in the history)'),
    reasonEl,
    h('button', { type: 'submit' }, decision === 'correct' ? 'Save correction' : 'Contest claim'),
    h('button', { type: 'button', onclick: () => { formArea.replaceChildren(); wrap.querySelector('button')?.focus(); } }, 'Cancel'));
    formArea.replaceChildren(form);
    (statementEl ?? reasonEl).focus();
  };
  if (c.status !== 'accepted') wrap.append(h('button', { type: 'button', 'data-key': `accept:${c.id}`, onclick: () => act(() => vault.reviewClaim(c.id, { decision: 'accept' }), 'Claim accepted.') }, 'Accept'));
  if (c.status !== 'contested') wrap.append(h('button', { type: 'button', 'data-key': `contest:${c.id}`, onclick: () => reasonForm('contest') }, 'Contest…'));
  wrap.append(h('button', { type: 'button', 'data-key': `correct:${c.id}`, onclick: () => reasonForm('correct') }, 'Correct…'));
  return [wrap, formArea];
}

function renderClaims() {
  const notes = $('#interpreter-notes');
  notes.replaceChildren();
  if (lastInterpreterRun) {
    const r = lastInterpreterRun;
    notes.append(h('div', { class: 'note' },
      h('p', {}, `Last interpreter run: ${r.proposed} new proposal(s), ${r.skipped} already present or previously reviewed, ${r.refused.length} refused by the policy rules.`),
      r.declined.length ? h('p', {}, `The interpreter declined ${r.declined.length} sentence(s) because they touch your boundaries (${[...new Set(r.declined.flatMap((d) => d.topics))].join(', ')}).`) : null,
      r.refused.length ? h('ul', {}, ...r.refused.map((x) => h('li', {}, `“${x.statement}” — ${x.code}`))) : null));
  }

  const claims = vault.claims().filter((c) => filter === 'all' || c.status === filter);
  const list = $('#claim-list');
  if (!claims.length) {
    list.replaceChildren(h('p', { class: 'muted' }, vault.claims().length ? 'No claims match this filter.' : 'No interpretations yet. Press “Run demonstration interpreter”.'));
    return;
  }
  list.replaceChildren(...claims.map((c) => {
    const cur = c.versions[c.versions.length - 1];
    const lastReview = c.reviews[c.reviews.length - 1];
    return h('article', { class: `card claim status-${c.status}`, 'aria-labelledby': domId('cl', c.id), 'data-card': `cl:${c.id}`, tabindex: '-1' },
      h('p', { class: 'meta' }, provenanceBadge(c), h('span', { class: `pill ${c.status}` }, statusLabel(c.status)), ...c.topics.map((t) => h('span', { class: 'tag' }, t))),
      h('h3', { id: domId('cl', c.id), class: 'statement' }, cur.statement, ' ', h('span', { class: 'muted' }, `(${c.id}, v${cur.n})`)),
      h('p', { class: 'confidence' }, h('strong', {}, `Confidence: ${c.confidence.level}. `), c.confidence.basis),
      c.uncertainty ? h('p', { class: c.counterEvidence.length ? 'uncertainty contradiction' : 'uncertainty' }, c.counterEvidence.length ? '⚠ Contradicting evidence. ' : 'Note: ', c.uncertainty) : null,
      c.support !== 'intact' ? h('p', { class: 'uncertainty' }, c.support === 'erased' ? 'All evidence for this claim has been erased.' : 'Some evidence for this claim has been erased.') : null,
      lastReview && lastReview.reason ? h('p', { class: 'participant-note' }, h('strong', {}, 'Your note: '), lastReview.reason) : null,
      citationList(cur.citations, 'Supporting evidence'),
      c.counterEvidence.length ? citationList(c.counterEvidence, 'Contradicting evidence') : null,
      c.versions.length > 1 || c.reviews.length
        ? h('details', { class: 'history' }, h('summary', {}, `History (${c.versions.length} version(s), ${c.reviews.length} review(s))`),
          h('ol', {}, ...c.versions.map((v) => h('li', {}, `v${v.n} by ${v.author} at ${fmt(v.at)}: “${v.statement}”${v.reason ? ` — reason: ${v.reason}` : ''}`))),
          h('ul', {}, ...c.reviews.map((r) => h('li', {}, `${fmt(r.at)}: ${r.decision}${r.reason ? ` — “${r.reason}”` : ''}`))))
        : null,
      ...reviewControls(c));
  }));
}

function renderBoundaries() {
  const current = new Set(vault.snapshot().boundaries);
  $('#boundary-options').replaceChildren(...SENSITIVE_TOPICS.map((t) =>
    h('label', { class: 'inline' }, h('input', { type: 'checkbox', name: 'boundary', value: t, checked: current.has(t) }), ` ${t}`)));
}

function consentState(c, now) {
  if (c.revokedAt) return `revoked ${fmt(c.revokedAt)}`;
  if (now >= c.expiresAt) return 'expired';
  return 'active';
}

function renderConsents() {
  const s = vault.snapshot();
  const now = new Date().toISOString();
  const list = $('#consent-list');
  if (!s.consentOrder.length) {
    list.replaceChildren(h('p', { class: 'muted' }, 'No consents. Nothing can be shared.'));
    return;
  }
  list.replaceChildren(...s.consentOrder.slice().reverse().map((id) => {
    const c = s.consents[id];
    const st = consentState(c, now);
    const prior = s.disclosures.filter((d) => d.consentId === id);
    return h('article', { class: 'card', 'data-card': `k:${id}`, tabindex: '-1' },
      h('h4', {}, `${c.recipient} — ${c.purpose}`),
      h('p', { class: 'meta' }, h('span', { class: `pill ${st === 'active' ? 'accepted' : 'inactive'}` }, st), ` ${id}, granted ${fmt(c.grantedAt)}, expires ${fmt(c.expiresAt)}`),
      h('p', {}, `Covers: ${c.scope.statuses.join(', ')} claims${c.scope.includeEvidence ? ', with evidence quotes' : ', without evidence quotes'}. Disclosed ${prior.length} time(s).`),
      st === 'active' ? h('div', { class: 'actions' },
        h('button', { type: 'button', 'data-key': `preview:${id}`, onclick: () => showPreview(c) }, 'Preview what they would receive'),
        h('button', { type: 'button', class: 'danger', 'data-key': `revoke:${id}`, onclick: () => act(() => vault.revokeConsent(id, 'revoked in demo'), (r) =>
          r.priorDisclosures.length
            ? `Consent revoked. ${r.priorDisclosures.length} earlier disclosure(s) under it cannot be recalled; the recipient may still hold that data.`
            : 'Consent revoked. Nothing had been disclosed under it.') }, 'Revoke')) : null);
  }));
}

function payloadView(title, items) {
  return h('div', { class: 'payload' },
    h('h4', {}, title),
    items.length
      ? h('ul', {}, ...items.map((i) => h('li', {},
        h('strong', {}, i.statement), ` (${i.status}; ${i.generatorKind === 'simulated' ? 'simulated interpretation' : i.author}; confidence ${i.confidence})`,
        i.participantNote ? h('div', {}, `Participant’s note (travels with the claim): ${i.participantNote}`) : null,
        i.evidence && i.evidence.length ? h('div', {}, 'Quotes: ', ...i.evidence.map((e) => h('q', {}, e.quote ?? '')).flatMap((q, k) => (k ? [', ', q] : [q]))) : null)))
      : h('p', { class: 'muted' }, 'Nothing — no claims currently match this consent.'));
}

function showPreview(c) {
  try {
    const p = vault.previewDisclosure(c.recipient, c.purpose);
    $('#disclosure-output').replaceChildren(payloadView(`Preview for ${c.recipient} (${c.purpose}) — not sent, not logged`, p.payload));
    announce('Preview shown below the recipients list.');
  } catch (err) {
    announce(`Refused — ${err.message}`, 'error');
  }
}

function renderRecipients() {
  $('#recipient-list').replaceChildren(...SYNTHETIC_RECIPIENTS.flatMap((r) => r.purposes.map((p) =>
    h('button', {
      type: 'button',
      onclick: () => {
        try {
          const d = vault.requestDisclosure({ role: 'recipient', id: r.id }, { purpose: p });
          save(); render();
          $('#disclosure-output').replaceChildren(payloadView(`${r.id} received (${p}) — payload hash ${d.payloadHash.slice(0, 16)}…`, d.envelope.items));
          announce(`Disclosure made under consent ${d.envelope.consentId} and recorded in the history.`);
        } catch (err) {
          if (err.name !== 'PolicyError') throw err;
          save(); render();
          $('#disclosure-output').replaceChildren(h('div', { class: 'payload refused' }, h('h4', {}, `${r.id} was refused (${p})`), h('p', {}, err.message)));
          announce(`Request refused: ${err.code}. The attempt is recorded in the history.`, 'warn');
        }
      },
    }, `${r.id} asks for: ${p}`))));
}

function summarize(e) {
  const b = e.body;
  switch (e.type) {
    case 'record.created': return `record for ${b.participantId}`;
    case 'evidence.added': return `${b.evidenceId}: ${b.source.label}`;
    case 'evidence.redacted': return `${b.evidenceId} text erased`;
    case 'claim.proposed': return `${b.claimId}: “${b.statement}” [${b.generator.kind}]`;
    case 'claim.reviewed': return `${b.claimId}: ${b.decision}${b.correctedStatement ? ` → “${b.correctedStatement}”` : ''}`;
    case 'boundaries.set': return b.topics.join(', ') || '(none)';
    case 'consent.granted': return `${b.consentId}: ${b.recipient} / ${b.purpose}`;
    case 'consent.revoked': return `${b.consentId} revoked`;
    case 'disclosure.made': return `${b.disclosureId}: ${b.receipt.length} item(s) to ${b.recipient}`;
    case 'attempt.refused': return `${b.action}: ${b.code}`;
    default: return '';
  }
}

function renderLog() {
  $('#log-body').replaceChildren(...vault.events.slice().reverse().map((e) =>
    h('tr', { class: e.type === 'attempt.refused' ? 'refused' : '' },
      h('td', {}, e.seq), h('td', {}, fmt(e.at)), h('td', {}, `${e.actor.role}${e.actor.role === 'participant' ? '' : `: ${e.actor.id}`}`),
      h('td', {}, e.type), h('td', {}, summarize(e)), h('td', {}, h('code', { title: e.hash }, e.hash.slice(0, 10))))));
  $('#integrity').textContent = `${vault.events.length} events. Current head: ${vault.head.slice(0, 16)}… — note this value down to detect later truncation of an exported copy.`;
}

// ---------------------------------------------------------------- handlers

function wire() {
  $('#btn-interpret').addEventListener('click', () => {
    const r = act(() => runSimulatedInterpreter(vault));
    if (!r) return;
    lastInterpreterRun = { proposed: r.proposed.length, skipped: r.skipped, declined: r.declined, refused: r.refused };
    save(); render();
    announce(`The demonstration interpreter proposed ${r.proposed.length} interpretation(s) for your review and declined ${r.declined.length} sentence(s) at your boundaries.`);
  });

  $('#btn-export').addEventListener('click', () => {
    const blob = new Blob([vault.exportJson()], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = h('a', { href: url, download: `open-agency-record-${vault.head.slice(0, 8)}.json` });
    document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    announce(`Exported ${vault.events.length} events. Head hash ${vault.head.slice(0, 16)}…`);
  });

  $('#file-import').addEventListener('change', async (e) => {
    const file = e.target.files[0];
    e.target.value = '';
    if (!file) return;
    try {
      const imported = Vault.importRecord(await file.text());
      if (!confirm(`The record verified: ${imported.events.length} events, participant “${imported.participantId}”. Replace the current demo record with it?`)) return;
      vault = imported; lastInterpreterRun = null; save(); render();
      announce('Record imported and fully re-validated.');
    } catch (err) {
      announce(`Import rejected — ${err.message}`, 'error');
    }
  });

  $('#btn-verify').addEventListener('click', () => {
    const r = vault.verify();
    announce(r.ok ? `Integrity verified: ${r.events} events replayed through every rule; head ${r.head.slice(0, 16)}….` : `Integrity check FAILED: ${r.code} ${r.message ?? ''}`, r.ok ? 'ok' : 'error');
  });

  $('#btn-reset').addEventListener('click', () => {
    if (!confirm('Discard this demo record and start again from the synthetic example?')) return;
    try { localStorage.removeItem(STORAGE_KEY); localStorage.removeItem(NOTES_KEY); } catch {}
    vault = createSyntheticVault(); lastInterpreterRun = null; save(); render();
    announce('Demo reset to the synthetic example.');
  });

  for (const b of document.querySelectorAll('[data-filter]')) {
    b.addEventListener('click', () => {
      filter = b.dataset.filter;
      for (const o of document.querySelectorAll('[data-filter]')) o.setAttribute('aria-pressed', String(o === b));
      renderClaims();
    });
  }

  $('#form-evidence').addEventListener('submit', (e) => {
    e.preventDefault();
    act(() => vault.addEvidence({ content: $('#ev-text').value, sourceLabel: $('#ev-label').value, synthetic: $('#ev-synthetic').checked, kind: 'note' }), (id) => `Added ${id}.`);
    $('#ev-text').value = '';
  });

  $('#form-boundaries').addEventListener('submit', (e) => {
    e.preventDefault();
    const topics = [...document.querySelectorAll('input[name="boundary"]:checked')].map((i) => i.value);
    act(() => vault.setBoundaries(topics), 'Boundaries saved.');
  });

  const rsel = $('#c-recipient');
  const psel = $('#c-purpose');
  rsel.replaceChildren(...SYNTHETIC_RECIPIENTS.map((r) => h('option', { value: r.id }, r.id)));
  const fillPurposes = () => {
    const r = SYNTHETIC_RECIPIENTS.find((x) => x.id === rsel.value);
    psel.replaceChildren(...r.purposes.map((p) => h('option', { value: p }, p)));
  };
  rsel.addEventListener('change', fillPurposes);
  fillPurposes();

  $('#form-consent').addEventListener('submit', (e) => {
    e.preventDefault();
    const statuses = [...document.querySelectorAll('input[name="c-status"]:checked')].map((i) => i.value);
    const days = Math.max(1, Math.min(365, Number($('#c-days').value) || 30));
    act(() => vault.grantConsent({
      recipient: rsel.value, purpose: psel.value, statuses,
      includeEvidence: $('#c-evidence').checked,
      expiresAt: new Date(Date.now() + days * DAY).toISOString(),
    }), (id) => `Consent ${id} granted.`);
  });
}

// ------------------------------------------------------------- self-test

/** Scripted end-to-end check used for automated, offline verification (open with #selftest). */
async function selfTest() {
  const out = [];
  const check = (name, cond) => out.push(`${cond ? 'PASS' : 'FAIL'} ${name}`);
  const v = createSyntheticVault();
  const r = runSimulatedInterpreter(v);
  check('simulator proposed claims', r.proposed.length > 0);
  check('simulator declined bounded sentence', r.declined.length === 1);
  check('claims labelled simulated', v.claims().every((c) => c.generator.kind === 'simulated'));
  v.reviewClaim(r.proposed[0], { decision: 'accept' });
  v.reviewClaim(r.proposed[1], { decision: 'correct', reason: 'precision', correctedStatement: 'Walks there with a friend' });
  v.reviewClaim(r.proposed[2], { decision: 'contest', reason: 'not any more' });
  const rec = SYNTHETIC_RECIPIENTS[0];
  let refused = false;
  try { v.requestDisclosure({ role: 'recipient', id: rec.id }, { purpose: rec.purposes[0] }); } catch (e) { refused = e.code === 'NO_ACTIVE_CONSENT'; }
  check('no consent, no disclosure', refused);
  const k = v.grantConsent({ recipient: rec.id, purpose: rec.purposes[0], statuses: ['accepted', 'corrected'], expiresAt: new Date(Date.now() + DAY).toISOString() });
  const d = v.requestDisclosure({ role: 'recipient', id: rec.id }, { purpose: rec.purposes[0] });
  check('disclosure contains only reviewed, consented claims', d.envelope.items.length === 2 && d.envelope.items.every((i) => i.status !== 'proposed' && i.status !== 'contested'));
  check('corrected statement disclosed', d.envelope.items.some((i) => i.statement === 'Walks there with a friend'));
  check('revocation reports prior disclosure', v.revokeConsent(k).priorDisclosures.length === 1);
  const json = v.exportJson();
  const copy = Vault.importRecord(json, { expectedHead: v.head });
  check('export/import round trip', copy.head === v.head && copy.claims().length === v.claims().length);
  let tamper = false;
  try { Vault.importRecord(json.replace('Walks there with a friend', 'Walks there alone')); } catch { tamper = true; }
  check('tampered export rejected', tamper);
  check('integrity verify', v.verify().ok);
  // A request to a reserved, unresolvable domain. "Blocked" requires the browser to report a
  // Content-Security-Policy violation for it, not merely that the request failed.
  const violations = [];
  document.addEventListener('securitypolicyviolation', (e) => violations.push(`${e.violatedDirective} ${e.blockedURI}`));
  let sent = false;
  try { const x = new XMLHttpRequest(); x.open('GET', 'https://example.invalid/csp-probe', false); x.send(); sent = true; } catch { /* expected */ }
  await new Promise((r) => setTimeout(r, 200));
  check('network blocked by content security policy', !sent && violations.some((v) => v.startsWith('connect-src') && v.includes('example.invalid')));
  check('default boundaries applied', DEFAULT_BOUNDARIES.every((t) => v.snapshot().boundaries.includes(t)));
  const pre = h('pre', { id: 'selftest-result' }, out.join('\n') + `\nSELFTEST ${out.every((l) => l.startsWith('PASS')) ? 'OK' : 'FAILED'}`);
  document.body.prepend(pre);
}

load();
wire();
render();
if (location.hash === '#selftest') selfTest();
