# Accessibility

The demo is meant to be usable with a keyboard, with a screen reader, at large text sizes and on
narrow screens. This document says what has been checked and how, and what has not.

## Design

- Semantic HTML throughout: one `h1`, ordered headings, one `main` landmark, labelled sections
  and navigation, native buttons and form controls.
- Every control has a visible label or an accessible name. Status messages are announced through a
  polite live region.
- After every action, keyboard focus returns to a sensible place: the control that was used, or
  the card it acted on.
- There is a skip link and a visible focus indicator (a 3 px outline) on every focusable element.
- Light and dark colour schemes follow the system setting. Animations are disabled when the system
  asks for reduced motion.
- Meaning is never carried by colour alone. Claim status, the simulated label and refusals are
  always written out.

## Automated audit

`node scripts/a11y-check.mjs` audits the single-file demo in headless Chrome. It first populates
the page by running the simulated interpreter and opening every collapsible section. It then checks
four variants: light and dark colour schemes, each at 1280 px and 320 px wide. The audit
implements the parts of WCAG 2.2 level A and AA that can be decided mechanically:

| Criterion | What is checked |
|---|---|
| 1.1.1 Non-text content | images have text alternatives |
| 1.3.1 Info and relationships | heading order, a single `h1` and `main`, label and ARIA references resolve |
| 1.4.3 Contrast (minimum) | every rendered text element, and placeholders: at least 4.5:1, or 3:1 for large text |
| 1.4.10 Reflow | no horizontal scrolling at 320 px |
| 1.4.11 Non-text contrast | focus indicators at least 3:1 against their background |
| 1.4.12 Text spacing | no clipped content with WCAG's increased line, letter and word spacing |
| 2.1.1 Keyboard, 2.4.3 Focus order | every control can take focus; no positive `tabindex` |
| 2.4.2 Page titled, 3.1.1 Language of page | title and `lang` present |
| 2.4.7 Focus visible | a visible outline or shadow on every focused control |
| 2.5.8 Target size (minimum) | buttons and button-like controls are at least 24 × 24 px |
| 4.1.2 Name, role, value | every control has an accessible name; ids are unique |
| 4.1.3 Status messages | a live region exists |

**Result for 0.1.0-rc.6: 0 issues in all four variants.** The audit checked 95 controls, 377 text
elements and 83 focus indicators. The lowest text contrast is 5.93:1 in light mode and 6.84:1 in
dark mode. rc.6 added a guided walkthrough to the demo. Earlier results: rc.4 and rc.5 also had
0 issues.

To show that the audit can actually fail, it was also run against the rc.3 styles. It reported 42
issues there:

- the "show in context" toggles were 16 px tall, below the 24 px minimum;
- placeholder text had a contrast of 3.54:1.

Both were fixed in rc.4.

## Not done

- **No testing with assistive technologies or their users.** That includes screen readers
  (VoiceOver, NVDA, JAWS), voice control, switch access and screen magnifiers. Automated checks
  cannot tell whether the page is understandable, or whether the reading order and announcements
  make sense. This is the most important missing piece.
- **Chrome only.** The audit has not been run in Firefox or Safari.
- **Mechanical criteria only.** Criteria that need human judgement have not been assessed. These
  include meaningful sequence, clear labels and instructions, consistent navigation, and error
  suggestions.
- **No conformance claim.** Passing these checks does not make the demo WCAG-conformant.
