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
  closest(selector) { return this.inside === selector ? this : null; }
  focus() { this.focused = true; }
  querySelector() { return new El(); }
}

function openPage({ gsap } = {}) {
  const steps = [...html.matchAll(/<figure data-step="(.+?)" data-title="(.+?)" data-copy="(.+?)">/g)];
  const figures = steps.map(([, step, title, copy]) => new El({ dataset: { step, title, copy } }));
  const [root, header, menu, nav] = Array.from({ length: 4 }, () => new El());
  header.contains = (el) => [header, menu, nav].includes(el);
  menu.inside = '.menu';
  const [title, copy, number] = ['title', 'copy', 'step'].map((k) => new El({ textContent: figures[0].dataset[k] }));
  const found = { header, '.menu': menu, '#site-nav': nav, '#journey-title': title, '#journey-copy': copy, '.journey-number': number };
  const document = new El({
    documentElement: root,
    querySelector: (selector) => found[selector],
    querySelectorAll: () => figures,
  });
  const timers = [];
  const watched = [];
  let report = () => {};
  let margin = '';
  const window = {
    document,
    gsap,
    ScrollTrigger: gsap && { create: (options) => gsap.triggers.push(options) },
    addEventListener() {},
    setTimeout: (fn) => timers.push(fn),
    clearTimeout() {},
    IntersectionObserver: class {
      constructor(callback, options) { report = callback; margin = options.rootMargin; }
      observe(el) { watched.push(el); }
    },
  };
  window.window = window;
  runInNewContext(read('motion.js'), window);
  return {
    root, document, menu, nav,
    isOpen: () => header.classList.contains('is-open'),
    story: () => `${number.textContent} ${title.textContent}`,
    /** Tells the page which photos have their top edge above the middle of the screen. */
    scrollPast(count) {
      assert.equal(margin, '1000000px 0px -50% 0px');
      report(watched.map((target, i) => ({ target, isIntersecting: i < count })));
      return this.story();
    },
    runTimers: () => timers.splice(0).forEach((fn) => fn()),
  };
}

test('the menu button opens and closes the menu', () => {
  const { document, menu, nav, isOpen } = openPage();
  const press = () => { menu.fire('click'); document.fire('click', { target: menu }); }; // clicks bubble
  const ways = {
    'the button': press,
    'a link in it': () => document.fire('click', { target: nav }),
    'the page around it': () => document.fire('click'),
    'Tab, past the last link': () => document.fire('focusin'),
    'Escape': () => document.fire('keydown', { key: 'Escape' }), // Safari does not focus a button that was clicked
  };
  for (const [way, close] of Object.entries(ways)) {
    press();
    assert.equal(isOpen(), true);
    document.fire('focusin', { target: nav });
    assert.equal(menu.attributes['aria-expanded'], 'true');
    close();
    assert.equal(isOpen(), false, `closed by ${way}`);
    assert.equal(menu.attributes['aria-expanded'], 'false');
  }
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

test('turning motion off half way through a text change leaves the right text, readable', () => {
  const cleared = [];
  let killed = 0;
  const change = { to: () => change, add: () => change, kill: () => (killed += 1) }; // never gets to finish
  const intro = { from: () => intro };
  const gsap = {
    triggers: [],
    registerPlugin() {}, to() {}, from() {}, fromTo() {},
    set: (els, vars) => cleared.push([els.length, vars.clearProps]),
    timeline: (options) => (options ? intro : change),
    context: (fn) => (fn(), { revert() {} }),
    matchMedia: () => ({ add: (_query, fn) => (gsap.turnMotionOff = fn()) }),
  };
  const page = openPage({ gsap });
  assert.equal(page.scrollPast(3), '01 Arrive under shelter.', 'GSAP changes the text while it animates');
  gsap.triggers[2].onEnter();
  gsap.turnMotionOff();
  assert.equal(page.story(), '03 Rest at the edge.');
  assert.equal(killed, 1);
  assert.deepEqual(cleared, [[3, 'opacity,transform']]);
});

test('scrolling is smooth only while a link is followed', () => {
  assert.doesNotMatch(css, /html\{scroll-behavior:smooth\}/);
  const page = openPage();
  const smooth = () => page.root.classList.contains('is-gliding');
  page.document.fire('click', { target: new El() });
  assert.equal(smooth(), false);
  page.document.fire('click', { target: new El({ inside: 'a[href^="#"]' }) });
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
