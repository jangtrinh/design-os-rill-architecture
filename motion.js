/* global gsap, ScrollTrigger */
// The menu, the links and the story text work on their own. GSAP only adds movement.
const root = document.documentElement;

// Smooth scrolling is on only while a link is followed. Left on, it keeps ScrollTrigger
// from reaching the top to measure, and every trigger is off after a resize.
let gliding;
document.addEventListener('click', ({ target }) => {
  if (!target.closest('a[href^="#"]')) return;
  root.classList.add('is-gliding');
  clearTimeout(gliding);
  gliding = setTimeout(() => root.classList.remove('is-gliding'), 100); // a scroll under way stays smooth
});

const header = document.querySelector('header');
const menu = document.querySelector('.menu');
function toggleMenu(open) {
  header.classList.toggle('is-open', open);
  menu.setAttribute('aria-expanded', open);
}
menu.addEventListener('click', () => toggleMenu(!header.classList.contains('is-open')));
document.addEventListener('click', ({ target }) => { if (!target.closest('.menu')) toggleMenu(false); });
document.addEventListener('focusin', ({ target }) => { if (!header.contains(target)) toggleMenu(false); });
document.addEventListener('keydown', (event) => {
  if (event.key !== 'Escape' || !header.classList.contains('is-open')) return;
  toggleMenu(false);
  menu.focus();
});

const title = document.querySelector('#journey-title');
const copy = document.querySelector('#journey-copy');
const number = document.querySelector('.journey-number');
const figures = [...document.querySelectorAll('.journey-images figure')];
function showStep({ dataset }) {
  title.textContent = dataset.title;
  copy.textContent = dataset.copy;
  number.textContent = dataset.step;
}
// A photo counts as passed once its top edge is above the middle of the screen.
let animated = false;
const passed = new Set();
function showCurrentStep() {
  showStep(figures.filter((figure) => passed.has(figure)).at(-1) || figures[0]);
}
const watcher = new IntersectionObserver((entries) => {
  entries.forEach(({ target, isIntersecting }) => passed[isIntersecting ? 'add' : 'delete'](target));
  if (!animated) showCurrentStep();
}, { rootMargin: '1000000px 0px -50% 0px' });
figures.forEach((figure) => watcher.observe(figure));

if (window.gsap && window.ScrollTrigger) {
  gsap.registerPlugin(ScrollTrigger);
  const media = gsap.matchMedia();
  media.add('(prefers-reduced-motion: no-preference)', () => {
    animated = true;
    let change;
    const context = gsap.context(() => {
      gsap.timeline({ defaults: { ease: 'power3.out' } }).from('header', { opacity: 0, y: -20, duration: .8 }).from('.hero-title>*', { opacity: 0, y: 45, duration: 1, stagger: .12 }, '-=.3').from('.hero-meta>*', { opacity: 0, y: 20, stagger: .1 }, '-=.5');
      gsap.to('.hero>img', { scale: 1.13, yPercent: 6, ease: 'none', scrollTrigger: { trigger: '.hero', start: 'top top', end: 'bottom top', scrub: 1 } });
      gsap.from('.premise h2', { y: 80, opacity: 0, ease: 'power3.out', scrollTrigger: { trigger: '.premise', start: 'top 70%' } });
      gsap.from('.site-story figure', { clipPath: 'inset(12% 12% 12% 12%)', ease: 'none', scrollTrigger: { trigger: '.site-story', start: 'top 85%', end: 'center center', scrub: .8 } });
      figures.forEach((figure) => {
        ScrollTrigger.create({ trigger: figure, start: 'top center', end: 'bottom center', onEnter: () => updateStory(figure), onEnterBack: () => updateStory(figure) });
        gsap.fromTo(figure.querySelector('img'), { scale: 1.12 }, { scale: 1, ease: 'none', scrollTrigger: { trigger: figure, start: 'top bottom', end: 'bottom top', scrub: .8 } });
      });
      function updateStory(figure) {
        change = gsap.timeline().to([title, copy, number], { opacity: 0, y: 14, duration: .2 }).add(() => showStep(figure)).to([title, copy, number], { opacity: 1, y: 0, duration: .45, stagger: .05 });
      }
      gsap.from('.material', { y: 90, opacity: 0, stagger: .15, ease: 'power3.out', scrollTrigger: { trigger: '.material-grid', start: 'top 75%' } });
      gsap.to('.closing>img', { scale: 1.1, ease: 'none', scrollTrigger: { trigger: '.closing', start: 'top bottom', end: 'bottom bottom', scrub: 1 } });
    });
    return () => {
      animated = false;
      context.revert();
      if (change) change.kill();
      gsap.set([title, copy, number], { clearProps: 'opacity,transform' });
      showCurrentStep();
    };
  });
}
