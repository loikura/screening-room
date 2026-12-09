import './site.js';
import { showEntryDate } from './entry-date.js';

const $ = id => document.getElementById('screening-' + id);
const status = $('status');
const message = $('message');
const progress = $('progress');
const selection = $('selection');
const sheet = selection.querySelector('.screening-sheet');
const next = $('next');
const archive = $('archive');
const retry = $('retry');
const url = new URL(location.href);
const interval = 20_000;
const storageKey = 'yorunote-screening-round';
let entries = [];
let played = new Set();
let currentId;
let timer;
let progressAnimation;
let stopFlip;
let upcoming;

function restorePlayback() {
  try {
    const saved = JSON.parse(sessionStorage.getItem(storageKey)) ?? {};
    const seen = new Set(Array.isArray(saved.played) ? saved.played : []);
    played = new Set(entries.filter(item => seen.has(item.id)).map(item => item.id));
    currentId = saved.currentId;
  } catch {
    // Playback can still run when session storage is unavailable.
  }
}

function rememberPlayback() {
  try {
    sessionStorage.setItem(storageKey, JSON.stringify({ currentId, played: [...played] }));
  } catch {
    // Keep the current round in memory.
  }
}

function stopAutoplay() {
  clearTimeout(timer);
  progressAnimation?.cancel();
}

function scheduleNext() {
  stopAutoplay();
  if (entries.length < 2 || document.hidden) return;
  upcoming ??= nextEntry();
  if (upcoming?.item.image) new Image().src = upcoming.item.image;
  timer = setTimeout(pick, interval);
  progressAnimation = progress.animate(
    [{ transform: 'scaleX(0)' }, { transform: 'scaleX(1)' }],
    { duration: interval, easing: 'linear' }
  );
}

function flipSheet() {
  stopFlip?.();
  if (selection.hidden) return;
  const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const previous = sheet.cloneNode(true);
  previous.setAttribute('aria-hidden', 'true');
  previous.inert = true;
  previous.classList.add('screening-sheet-previous');
  for (const node of previous.querySelectorAll('[id]')) node.removeAttribute('id');
  sheet.before(previous);
  selection.dataset.flipping = reduced ? 'gentle' : 'page';

  const outgoing = previous.animate(reduced ? [
    { transform: 'none', zIndex: 3, opacity: 1, easing: 'ease-out' },
    { offset: .5, transform: 'translate(-9px, -20px)', zIndex: 3, opacity: 1 },
    { offset: .57, transform: 'translate(-8px, -19px)', zIndex: 3, opacity: 1 },
    { offset: .58, transform: 'translate(-8px, -19px)', zIndex: 0, opacity: 1 },
    { offset: .82, transform: 'translate(4px, -11px)', zIndex: 0, opacity: .9 },
    { transform: 'translate(1px, 4px)', zIndex: 0, opacity: 0 }
  ] : [
    { transform: 'none', zIndex: 3, opacity: 1, easing: 'cubic-bezier(.32,.05,.32,1)' },
    { offset: .43, transform: 'translate(-5%, -36px) rotate(-5deg) scale(1.01)', zIndex: 3, opacity: 1 },
    { offset: .55, transform: 'translate(-4%, -32px) rotate(-4deg) scale(.99)', zIndex: 3, opacity: 1 },
    { offset: .56, transform: 'translate(-4%, -32px) rotate(-4deg) scale(.99)', zIndex: 0, opacity: 1 },
    { offset: .78, transform: 'translate(3%, -14px) rotate(1.1deg) scale(.975)', zIndex: 0, opacity: .86 },
    { transform: 'translate(1%, 5px) scale(.96)', zIndex: 0, opacity: 0 }
  ], { duration: reduced ? 600 : 710, fill: 'both' });
  const incoming = sheet.animate(reduced ? [
    { transform: 'translateY(5px)', opacity: .88 },
    { transform: 'none', opacity: 1 }
  ] : [
    { transform: 'translate(1%, 14px) scale(.97)', opacity: .92 },
    { offset: .38, transform: 'translate(.7%, 8px) scale(.982)', opacity: 1, easing: 'cubic-bezier(.23,1,.32,1)' },
    { transform: 'none', opacity: 1 }
  ], { duration: reduced ? 420 : 620, fill: 'backwards' });

  const clear = () => {
    outgoing.cancel();
    incoming.cancel();
    previous.remove();
    if (stopFlip === clear) {
      delete selection.dataset.flipping;
      stopFlip = undefined;
    }
  };
  stopFlip = clear;
  outgoing.finished.then(clear, () => {});
}

function show(item) {
  if (currentId !== item.id) flipSheet();
  currentId = item.id;
  played.add(currentId);
  $('image').src = item.image;
  $('category').textContent = item.category;
  showEntryDate($('date'), item.createdAt);
  $('entry-title').textContent = item.title;
  $('excerpt').textContent = item.note;
  $('excerpt').hidden = !item.note;
  $('read').href = '/posts/' + item.id + '?from=screening';
  url.searchParams.set('entry', item.id);
  history.replaceState(history.state, '', url);
  message.hidden = true;
  selection.hidden = false;
  rememberPlayback();
  scheduleNext();
}

function nextEntry() {
  let available = entries.filter(item => !played.has(item.id));
  const newRound = !available.length;
  if (newRound) available = entries.length > 1 ? entries.filter(item => item.id !== currentId) : entries;
  const item = available[Math.floor(Math.random() * available.length)];
  return item ? { item, newRound } : null;
}

function pick() {
  const selected = upcoming ?? nextEntry();
  upcoming = null;
  if (!selected) return;
  if (selected.newRound) played.clear();
  show(selected.item);
}

async function load() {
  status.textContent = '正在翻找碎碎念…';
  retry.hidden = true;
  const loaded = [];
  try {
    let page;
    do {
      const response = await fetch('/api/entries?offset=' + loaded.length);
      if (!response.ok) throw new Error('无法读取碎碎念');
      page = await response.json();
      if (!Array.isArray(page.entries) || (page.more && !page.entries.length)) {
        throw new Error('分页没有返回可继续读取的条目');
      }
      loaded.push(...page.entries);
    } while (page.more);
  } catch {
    status.textContent = '暂时无法读取碎碎念。';
    retry.hidden = false;
    return;
  }

  entries = [...new Map(loaded.map(item => [item.id, item])).values()];
  if (entries.length === 0) {
    status.textContent = '还没有发布碎碎念。';
    archive.hidden = false;
    return;
  }
  restorePlayback();
  next.hidden = entries.length === 1;
  progress.hidden = next.hidden;
  const requested = entries.find(item => item.id === url.searchParams.get('entry'));
  if (requested) show(requested);
  else pick();
}

next.addEventListener('click', pick);
retry.addEventListener('click', load);
document.addEventListener('visibilitychange', scheduleNext);
addEventListener('pagehide', () => {
  stopAutoplay();
  stopFlip?.();
});
addEventListener('pageshow', event => {
  if (event.persisted) scheduleNext();
});
load();
