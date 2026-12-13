// In-page accessibility audit, injected by scripts/a11y-check.mjs into a copy of the
// single-file demo. It checks a subset of WCAG 2.2 level A/AA criteria that can be decided
// mechanically. It is not a substitute for testing with assistive-technology users.
(async () => {
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const issues = [];
  const stats = {};
  const flag = (rule, el, detail) => issues.push({ rule, el: describe(el), detail });
  function describe(el) {
    if (!el || !el.tagName) return String(el);
    let s = el.tagName.toLowerCase();
    if (el.id) s += `#${el.id}`;
    const cls = typeof el.className === 'string' && el.className.trim() ? `.${el.className.trim().split(/\s+/).join('.')}` : '';
    const text = (el.textContent || '').trim().replace(/\s+/g, ' ').slice(0, 40);
    return `${s}${cls}${text ? ` "${text}"` : ''}`;
  }

  // Populate the page: run the simulated interpreter and open every disclosure widget.
  await wait(300);
  document.getElementById('btn-interpret')?.click();
  await wait(600);
  for (const d of document.querySelectorAll('details')) d.open = true;
  await wait(200);

  const isRendered = (el) => el.getClientRects().length > 0 && getComputedStyle(el).visibility !== 'hidden';
  const isVisuallyHidden = (el) => el.closest('.visually-hidden') !== null;
  const textOf = (ids) => ids.split(/\s+/).map((id) => document.getElementById(id)?.textContent?.trim() ?? '').join(' ').trim();
  function accessibleName(el) {
    if (el.getAttribute('aria-labelledby')) return textOf(el.getAttribute('aria-labelledby'));
    if (el.getAttribute('aria-label')) return el.getAttribute('aria-label').trim();
    if (el.labels && el.labels.length) return [...el.labels].map((l) => l.textContent.trim()).join(' ').trim();
    if (['BUTTON', 'A', 'SUMMARY'].includes(el.tagName)) return el.textContent.trim();
    return (el.getAttribute('title') || '').trim();
  }

  // 3.1.1 language, 2.4.2 title
  if (!document.documentElement.lang) flag('3.1.1 page language', document.documentElement, 'missing lang');
  if (!document.title.trim()) flag('2.4.2 page title', document.head, 'empty title');

  // 4.1.2 name, role, value: every control has an accessible name
  const controls = [...document.querySelectorAll('a[href], button, input:not([type=hidden]), select, textarea, summary, [role=button], [tabindex]')];
  stats.controls = controls.length;
  for (const el of controls) {
    if (el.matches('[tabindex="-1"]') && !el.matches('a, button, input, select, textarea, summary')) continue;
    if (!accessibleName(el)) flag('4.1.2 accessible name', el, 'control has no accessible name');
  }

  // 4.1.1/4.1.2 unique ids; ARIA and label references resolve
  const seen = new Map();
  for (const el of document.querySelectorAll('[id]')) seen.set(el.id, (seen.get(el.id) || 0) + 1);
  for (const [id, n] of seen) if (n > 1) flag('4.1.2 unique ids', document.getElementById(id), `id "${id}" used ${n} times`);
  for (const el of document.querySelectorAll('[aria-labelledby], [aria-describedby], [aria-controls], label[for]')) {
    for (const attr of ['aria-labelledby', 'aria-describedby', 'aria-controls', 'for']) {
      const v = el.getAttribute(attr);
      if (v) for (const id of v.split(/\s+/)) if (!document.getElementById(id)) flag('1.3.1 broken reference', el, `${attr} -> missing #${id}`);
    }
  }

  // 1.3.1 headings and landmarks
  const headings = [...document.querySelectorAll('h1, h2, h3, h4, h5, h6')].filter(isRendered);
  stats.headings = headings.length;
  if (document.querySelectorAll('h1').length !== 1) flag('1.3.1 headings', document.body, `${document.querySelectorAll('h1').length} h1 elements`);
  let prev = 0;
  for (const h of headings) {
    const lvl = Number(h.tagName[1]);
    if (prev && lvl > prev + 1) flag('1.3.1 heading order', h, `h${prev} followed by h${lvl}`);
    prev = lvl;
  }
  if (document.querySelectorAll('main').length !== 1) flag('1.3.1 landmarks', document.body, 'expected exactly one <main>');
  if (!document.querySelector('[role=status], [aria-live]')) flag('4.1.3 status messages', document.body, 'no live region');
  for (const img of document.querySelectorAll('img:not([alt])')) flag('1.1.1 text alternative', img, 'img without alt');

  // 1.4.3 contrast (text), 1.4.11 non-text contrast (focus indicators)
  const parse = (c) => {
    const m = c.match(/rgba?\(([^)]+)\)/);
    if (!m) return null;
    const p = m[1].split(/[\s,/]+/).filter(Boolean).map(Number);
    return { r: p[0], g: p[1], b: p[2], a: p.length > 3 ? p[3] : 1 };
  };
  const over = (top, bottom) => ({ r: top.r * top.a + bottom.r * (1 - top.a), g: top.g * top.a + bottom.g * (1 - top.a), b: top.b * top.a + bottom.b * (1 - top.a), a: 1 });
  function background(el) {
    const layers = [];
    for (let e = el; e; e = e.parentElement) {
      const c = parse(getComputedStyle(e).backgroundColor);
      if (c && c.a > 0) { layers.push(c); if (c.a >= 1) break; }
    }
    let bg = { r: 255, g: 255, b: 255, a: 1 };
    for (const l of layers.reverse()) bg = over(l, bg);
    return bg;
  }
  const lum = ({ r, g, b }) => {
    const f = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; };
    return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
  };
  const ratio = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
  let checkedText = 0;
  let minRatio = Infinity;
  for (const el of document.body.querySelectorAll('*')) {
    if (!isRendered(el) || isVisuallyHidden(el) || el.closest('#a11y-result')) continue;
    const ownText = [...el.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim());
    if (!ownText) continue;
    if (el.closest('.skip') && !el.matches(':focus')) continue; // off-screen until focused
    const cs = getComputedStyle(el);
    const bg = background(el);
    const fg = over(parse(cs.color), bg);
    const size = parseFloat(cs.fontSize);
    const large = size >= 24 || (size >= 18.66 && Number(cs.fontWeight) >= 700);
    const need = large ? 3 : 4.5;
    const r = ratio(fg, bg);
    checkedText++;
    minRatio = Math.min(minRatio, r);
    if (r < need) flag('1.4.3 contrast', el, `${r.toFixed(2)}:1 < ${need}:1 (${cs.color} on rgb(${Math.round(bg.r)}, ${Math.round(bg.g)}, ${Math.round(bg.b)}))`);
  }
  for (const el of document.querySelectorAll('input[placeholder], textarea[placeholder]')) {
    if (!isRendered(el)) continue;
    const ph = parse(getComputedStyle(el, '::placeholder').color);
    const bg = background(el);
    const r = ratio(over(ph, bg), bg);
    checkedText++;
    minRatio = Math.min(minRatio, r);
    if (r < 4.5) flag('1.4.3 contrast (placeholder)', el, `${r.toFixed(2)}:1`);
  }
  stats.textElementsChecked = checkedText;
  stats.minTextContrast = Number(minRatio.toFixed(2));

  // 2.1.1 / 2.4.3 keyboard: no positive tabindex. 2.4.7 focus visible, 1.4.11 indicator contrast
  for (const el of document.querySelectorAll('[tabindex]')) if (Number(el.getAttribute('tabindex')) > 0) flag('2.4.3 focus order', el, 'positive tabindex');
  const focusables = [...document.querySelectorAll('a[href], button:not([disabled]), input:not([disabled]), select, textarea, summary, [tabindex]:not([tabindex="-1"])')];
  let focusChecked = 0;
  for (const el of focusables) {
    const hiddenInput = isVisuallyHidden(el);
    if (!hiddenInput && !isRendered(el)) continue;
    el.focus({ preventScroll: true });
    if (document.activeElement !== el) { flag('2.1.1 keyboard', el, 'cannot receive focus'); continue; }
    // For the visually hidden file input, the visible indicator is on the following label.
    const shown = hiddenInput ? el.nextElementSibling : el;
    const cs = getComputedStyle(shown);
    const hasOutline = cs.outlineStyle !== 'none' && parseFloat(cs.outlineWidth) >= 2;
    const hasShadow = cs.boxShadow && cs.boxShadow !== 'none';
    focusChecked++;
    if (!hasOutline && !hasShadow) { flag('2.4.7 focus visible', el, 'no outline or box-shadow when focused'); continue; }
    if (hasOutline) {
      const r = ratio(over(parse(cs.outlineColor), background(shown.parentElement)), background(shown.parentElement));
      if (r < 3) flag('1.4.11 focus indicator contrast', el, `${r.toFixed(2)}:1 < 3:1`);
    }
    el.blur();
  }
  stats.focusIndicatorsChecked = focusChecked;

  // 2.5.8 target size (minimum 24 x 24 px), for buttons and button-like controls
  let targets = 0;
  for (const el of document.querySelectorAll('button, .button, summary, select, input:not([type=checkbox]):not([type=radio]):not([type=file])')) {
    if (!isRendered(el) || isVisuallyHidden(el)) continue;
    const r = el.getBoundingClientRect();
    targets++;
    if (r.width < 24 || r.height < 24) flag('2.5.8 target size', el, `${r.width.toFixed(0)}x${r.height.toFixed(0)}px`);
  }
  stats.targetsChecked = targets;

  // 1.4.10 reflow: no horizontal scrolling (meaningful at a 320 px viewport)
  stats.viewport = `${innerWidth}x${innerHeight}`;
  stats.bodyBackground = getComputedStyle(document.body).backgroundColor;
  stats.framed = window.parent !== window;
  const sw = document.documentElement.scrollWidth;
  if (sw > innerWidth + 1) {
    const wide = [...document.body.querySelectorAll('*')].filter((e) => isRendered(e) && !isVisuallyHidden(e) && e.getBoundingClientRect().right > innerWidth + 1 && !e.closest('pre')).slice(0, 5);
    flag('1.4.10 reflow', document.documentElement, `page is ${sw}px wide in a ${innerWidth}px viewport; e.g. ${wide.map(describe).join('; ')}`);
  }

  // 1.4.12 text spacing: apply the WCAG spacing overrides and look for clipped text
  const sp = document.createElement('style');
  sp.textContent = '* { line-height: 1.5 !important; letter-spacing: .12em !important; word-spacing: .16em !important; } p { margin-bottom: 2em !important; }';
  // The page CSP blocks inline style elements without a hash, so apply the overrides inline.
  for (const el of document.body.querySelectorAll('*')) {
    el.style.setProperty('line-height', '1.5', 'important');
    el.style.setProperty('letter-spacing', '.12em', 'important');
    el.style.setProperty('word-spacing', '.16em', 'important');
  }
  await wait(50);
  for (const el of document.body.querySelectorAll('*')) {
    // Form fields scroll their own content by design, so they are not counted as clipping.
    if (!isRendered(el) || isVisuallyHidden(el) || el.closest('pre') || el.matches('input, textarea, select')) continue;
    const cs = getComputedStyle(el);
    if (/(hidden|clip)/.test(cs.overflowX + cs.overflowY) && (el.scrollHeight > el.clientHeight + 2 || el.scrollWidth > el.clientWidth + 2)) {
      flag('1.4.12 text spacing', el, 'content clipped with spacing overrides');
    }
  }
  void sp;

  const pre = document.createElement('pre');
  pre.id = 'a11y-result';
  pre.textContent = JSON.stringify({ issues, stats });
  document.body.append(pre);
  if (window.parent !== window) window.parent.postMessage(pre.textContent, '*');
})();
