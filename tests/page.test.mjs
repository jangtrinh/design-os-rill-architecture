// Runs motion.js against a page small enough to drive by hand, and checks index.html itself.
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { test } from 'node:test';
import { runInNewContext } from 'node:vm';

const file = (name) => new URL(`../${name}`, import.meta.url);
const read = (name) => readFileSync(file(name), 'utf8');
const html = read('index.html');
const css = read('styles.css');

class El {
  constructor(props = {}) {
    const names = new Set();
    Object.assign(this, { attributes: {}, dataset: {}, handlers: {}, textContent: '', style: {} }, props);
    this.classList = {
      contains: (n) => names.has(n),
      add: (n) => names.add(n),
      remove: (n) => names.delete(n),
      toggle: (n, on = !names.has(n)) => (on ? names.add(n) : names.delete(n)),
    };
  }
  setAttribute(k, v) { this.attributes[k] = String(v); }
  addEventListener(type, fn) { (this.handlers[type] ??= []).push(fn); }
  fire(type, event = {}) { this.handlers[type]?.forEach((fn) => fn({ target: this, ...event })); }
  closest() { return this.link ? this : null; }
  focus() { this.focused = true; }
}

function openPage({ gsap } = {}) {
  const steps = [...html.matchAll(/<figure data-step="(.+?)" data-title="(.+?)" data-copy="(.+?)">/g)];
  const figures = steps.map(([, step, title, copy]) => new El({ dataset: { step, title, copy } }));
  const [root, header, menu, nav, title, copy, number] = Array.from({ length: 7 }, () => new El());
  const found = { header, '.menu': menu, '#site-nav': nav, '#journey-title': title, '#journey-copy': copy, '.journey-number': number };
  const document = new El({
    documentElement: root,
    querySelector: (selector) => found[selector],
    querySelectorAll: () => figures,
  });
  const timers = [];
  let report = () => {};
  const window = {
    document,
    gsap,
    ScrollTrigger: gsap && {},
    addEventListener() {},
    setTimeout: (fn) => timers.push(fn),
    clearTimeout() {},
    IntersectionObserver: class {
      constructor(callback) { report = callback; }
      observe() {}
    },
  };
  window.window = window;
  runInNewContext(read('motion.js'), window);
  return {
    root, document, header, menu, nav,
    /** Tells the page which photos have their top edge above the middle of the screen. */
    scrollPast(count) {
      report(figures.map((target, i) => ({ target, isIntersecting: i < count })));
      return `${number.textContent} ${title.textContent}`;
    },
    runTimers: () => timers.splice(0).forEach((fn) => fn()),
  };
}

test('the menu button opens and closes the menu', () => {
  const { document, header, menu, nav } = openPage();
  menu.fire('click');
  assert.equal(header.classList.contains('is-open'), true);
  assert.equal(menu.attributes['aria-expanded'], 'true');
  nav.fire('click');
  assert.equal(header.classList.contains('is-open'), false, 'following a link closes it');
  menu.fire('click');
  document.fire('keydown', { key: 'Escape' }); // Safari does not focus a button that was clicked
  assert.equal(menu.attributes['aria-expanded'], 'false');
  assert.equal(menu.focused, true, 'Escape hands focus back to the button');
});

test('the menu button is wired to the menu and comes right before it', () => {
  assert.match(html, /<button class="menu"[^>]* aria-expanded="false" aria-controls="site-nav">.*?<\/button><nav id="site-nav">/);
});

test('the story text follows the photos without GSAP', () => {
  const page = openPage();
  assert.equal(page.scrollPast(2), '02 Gather around light.');
  assert.equal(page.scrollPast(3), '03 Rest at the edge.');
  assert.equal(page.scrollPast(0), '01 Arrive under shelter.');
});

test('the story text follows the photos when GSAP has nothing to animate', () => {
  const page = openPage({ gsap: { registerPlugin() {}, matchMedia: () => ({ add() {} }) } });
  assert.equal(page.scrollPast(3), '03 Rest at the edge.');
});

test('GSAP alone changes the story text while it animates', () => {
  const gsap = { registerPlugin() {}, context: () => ({ revert() {} }), matchMedia: () => ({ add: (_query, fn) => (gsap.stop = fn()) }) };
  const page = openPage({ gsap });
  assert.equal(page.scrollPast(3), ' ');
  gsap.stop();
  assert.equal(page.scrollPast(3), '03 Rest at the edge.');
});

test('scrolling is smooth only while a link is followed', () => {
  assert.doesNotMatch(css, /html\{scroll-behavior:smooth\}/);
  const page = openPage();
  const smooth = () => page.root.classList.contains('is-gliding');
  page.document.fire('click', { target: new El() });
  assert.equal(smooth(), false);
  page.document.fire('click', { target: new El({ link: true }) });
  assert.equal(smooth(), true);
  page.runTimers();
  assert.equal(smooth(), false);
});

test('only the first photo is asked for right away', () => {
  const [first, ...rest] = html.match(/<img [^>]*>/g);
  assert.doesNotMatch(first, /loading=/);
  rest.forEach((img) => assert.match(img, /loading="lazy"/));
});

test('every local link and file on the page exists', () => {
  const ids = new Set([...html.matchAll(/\sid="([^"]+)"/g)].map((m) => m[1]));
  for (const [, target] of html.matchAll(/\s(?:href|src)="([^"]+)"/g)) {
    if (target.startsWith('#')) assert.ok(ids.has(target.slice(1)), target);
    else if (!/^(https?|mailto):/.test(target)) assert.ok(existsSync(file(target)), target);
  }
});

test('every icon ships with the page', () => {
  assert.doesNotMatch(html, /unpkg/);
  const used = new Set([...html.matchAll(/class="ph (ph-[a-z-]+)"/g)].map((m) => m[1]));
  assert.ok(used.size > 0);
  for (const icon of used) assert.ok(css.includes(`.${icon}:before{content:`), icon);
  for (const [, target] of css.matchAll(/url\(([^)]+)\)/g)) assert.ok(existsSync(file(target)), target);
});
