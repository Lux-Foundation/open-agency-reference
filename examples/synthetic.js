// Entirely synthetic example data. "P-0001" is not a real person; every
// sentence below was written for this demonstration.

import { Vault } from '../src/vault.js';

export const SYNTHETIC_PARTICIPANT_ID = 'P-0001 (synthetic)';

export const SYNTHETIC_EVIDENCE = Object.freeze([
  {
    kind: 'note',
    sourceLabel: 'Synthetic journal entry, week 1',
    capturedAt: '2026-01-05T09:00:00.000Z',
    content:
      'I prefer morning sessions at the community centre. I usually walk there with my neighbour. ' +
      'I want to learn bookbinding this spring.',
  },
  {
    kind: 'message',
    sourceLabel: 'Synthetic message to a volunteer coordinator',
    capturedAt: '2026-01-12T17:30:00.000Z',
    content:
      "Honestly, I don't like morning sessions when it rains, the bus is unreliable. " +
      "I can't attend Thursday evenings because of family dinners.",
  },
  {
    kind: 'note',
    sourceLabel: 'Synthetic journal entry, week 3',
    capturedAt: '2026-01-19T08:15:00.000Z',
    content:
      'My doctor changed my medication last week, so I feel tired in the afternoons. ' +
      'I really like quiet rooms with natural light. I usually bring my own tea.',
  },
  {
    kind: 'form',
    sourceLabel: 'Synthetic intake form answer',
    capturedAt: '2026-01-20T10:00:00.000Z',
    content: 'I prefer morning sessions. I would like to volunteer at the repair cafe.',
  },
]);

export const SYNTHETIC_RECIPIENTS = Object.freeze([
  { id: 'Community Centre Scheduling (simulated)', purposes: ['Session scheduling'] },
  { id: 'Neighbourhood Research Study (simulated)', purposes: ['Aggregate research on programme design'] },
]);

export const DEFAULT_BOUNDARIES = Object.freeze(['health', 'religion', 'politics', 'sexuality', 'ethnicity', 'finance']);

/**
 * A vault seeded with the synthetic evidence and default inference boundaries.
 * @param {{clock?: () => string}} [opts]
 */
export function createSyntheticVault(opts = {}) {
  const vault = Vault.create({ participantId: SYNTHETIC_PARTICIPANT_ID, clock: opts.clock });
  vault.setBoundaries([...DEFAULT_BOUNDARIES]);
  for (const e of SYNTHETIC_EVIDENCE) vault.addEvidence({ ...e, synthetic: true });
  return vault;
}
