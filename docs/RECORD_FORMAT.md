# Record format (`open-agency-record`, version 1)

An exported record is a UTF-8 JSON object:

```json
{
  "format": "open-agency-record",
  "formatVersion": 1,
  "participantId": "P-0001 (synthetic)",
  "exportedAt": "2026-02-01T10:00:00.000Z",
  "head": "<hash of the last event>",
  "eventCount": 17,
  "events": [ { "v": 1, "seq": 1, "at": "...", "actor": {...}, "type": "record.created", "body": {...}, "prev": null, "hash": "..." }, ... ],
  "blobs": { "<sha256 of text>": "<evidence text>", ... }
}
```

## Hashing

- `hash` of an event = lowercase hex SHA-256 of the **canonical JSON** of the event *without* its
  `hash` field. In canonical JSON, object keys are sorted by UTF-16 code units, there is no
  insignificant whitespace, strings are escaped as by `JSON.stringify`, and only finite numbers
  are allowed.
- `prev` is the previous event's `hash`, or `null` for the first event.
- Each key in `blobs` is the SHA-256 of its UTF-8 text.
- A citation's `quoteHash` = SHA-256 of `text.slice(start, end)`, where offsets are UTF-16 code
  unit indices, as in JavaScript strings.
- A disclosure's `payloadHash` = SHA-256 of the canonical JSON of
  `{recipient, purpose, consentId, at, items}` as delivered.

## Import rules (in order)

1. Structural checks: format, version, no unknown top-level fields, `events` array (non-empty,
   ≤ 20,000), `blobs` object, `eventCount` equal to the number of events. Total size ≤ 20 MB.
2. Chain: `seq` runs 1..n, each `prev` links to the previous event, each `hash` matches. `head`
   equals the last hash. If the caller supplies an expected head, it must match.
3. Content: each blob's hash matches its text. Every blob is referenced by some `evidence.added`
   event. No blob belongs only to evidence that is later erased.
4. Replay: every event is applied through the policy gate (`applyEvent`), exactly as when it was
   first recorded. Any violation rejects the whole record with `REPLAY_REJECTED`, giving the
   event number and the policy code.

The event body schemas are defined by the validation code in `src/policy.js`, which rejects
unexpected fields.

## Value rules

- **Identifiers** (evidence, claim, consent and disclosure ids) match `^[A-Za-z0-9][A-Za-z0-9._:-]{0,63}$`.
- **Timestamps** are exactly `YYYY-MM-DDTHH:MM:SS.sssZ` (UTC, millisecond precision) and must be
  a real calendar instant. Event timestamps never decrease.
- **Text** must be well-formed UTF-16 (no unpaired surrogates).
