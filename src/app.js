import { applyIcons, svg } from './icons.js';
import {
  PackLibrary,
  readJSON,
  rigBase,
  nextOption,
  withOption,
  pickLook,
  clampParameter,
  slideDirection,
} from './model.js';
import { Stage } from './stage.js';
import { renderParameters, setRange } from './parameters.js';

const $ = (id) => document.getElementById(id);
applyIcons();
let manifest,
  library,
  stage,
  current,
  desired,
  selected = null,
  scope = 'related',
  values = {},
  rows = new Map(),
  generation = 0;
const cards = new Map(),
  surface = $('surface'),
  canvas = $('stage'),
  message = $('stage-message');
const slotBy = (id) => manifest.slots.find((s) => s.id === id);
const announce = (text) => {
  $('announcer').textContent = text;
};
function status(text) {
  $('live-status').lastChild.textContent = text;
}
function note(text, again) {
  message.replaceChildren(document.createTextNode(text));
  message.hidden = false;
  if (again) {
    const b = document.createElement('button');
    b.type = 'button';
    b.textContent = '重试';
    b.onclick = again;
    message.append(b);
  }
}
function swatch(option, lazy = false) {
  const box = document.createElement('span');
  box.className = 'swatch';
  if (option.thumb) {
    const img = new Image();
    img.alt = '';
    img.decoding = 'async';
    img.loading = lazy ? 'lazy' : 'eager';
    img.src = new URL(option.thumb, rigBase);
    box.append(img);
  } else box.innerHTML = svg('none');
  return box;
}
function buildCards() {
  const root = $('cards');
  root.replaceChildren();
  cards.clear();
  for (const slot of manifest.slots) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'component-card';
    const info = document.createElement('span');
    info.className = 'component-info';
    const title = document.createElement('strong');
    title.textContent = slot.label;
    const sub = document.createElement('small');
    info.append(title);
    info.insertAdjacentHTML('beforeend', svg('right'));
    info.append(sub);
    button.append(document.createElement('span'), info);
    button.addEventListener('click', () => openPicker(slot.id));
    root.append(button);
    cards.set(slot.id, { button, sub, optionId: null });
  }
  $('slot-count').textContent = manifest.slots.length + ' 个部位';
}
function describeLook() {
  const families = new Set(
    Object.values(current)
      .map((id) => library.options.get(id).family)
      .filter((s) => s !== 'none'),
  );
  const body = library.options.get(current.body);
  if (families.size === 1) return body.name.split(' · ')[0];
  return '自由混搭';
}
function paintCards() {
  for (const slot of manifest.slots) {
    const c = cards.get(slot.id),
      opt = library.options.get(current[slot.id]);
    c.button.classList.toggle('current', selected === slot.id);
    c.button.setAttribute('aria-label', slot.label + '，当前 ' + opt.name + '，选择款式');
    if (c.optionId === opt.id) continue;
    c.button.firstElementChild.replaceWith(swatch(opt));
    c.sub.textContent = opt.name;
    c.optionId = opt.id;
  }
  $('look-name').textContent = describeLook();
}
function updateParams() {
  if (!current || !library) return;
  const opt = selected ? library.options.get(current[selected]) : null;
  const active = new Set(Object.values(current).flatMap((id) => library.options.get(id).params));
  $('related').textContent = selected ? '部件相关' : '常用参数';
  $('related').setAttribute('aria-pressed', String(scope === 'related'));
  $('all').setAttribute('aria-pressed', String(scope === 'all'));
  $('param-count').textContent = manifest.parameters.length;
  $('param-context').textContent = selected
    ? '正在调节' + slotBy(selected).label + ' · ' + opt.name
    : '切换部件后显示相关参数';
  rows = renderParameters($('params'), manifest.parameters, values, selected, opt, scope, active, (p, v) => {
    values[p.id] = clampParameter(p, v);
    stage.setValues(values);
  });
  $('params').scrollTop = 0;
}
function focusSlot(id) {
  selected = id;
  scope = 'related';
  paintCards();
  updateParams();
}
let idleTicket = 0;
function prefetch() {
  const ticket = ++idleTicket;
  const slot = slotBy(selected || 'hair'),
    id = current[slot.id];
  const run = async () => {
    try {
      for (const step of [1, -1]) {
        if (ticket !== idleTicket || !stage.scene) return;
        await library.prefetch(nextOption(slot, id, step));
        library.trim(stage.scene.textures);
      }
    } catch {
      /* A demand load can retry a failed speculative request. */
    }
  };
  if ('requestIdleCallback' in window) requestIdleCallback(run, { timeout: 1600 });
  else setTimeout(run, 400);
}
async function apply(selection, slot, initial = false) {
  const version = ++generation;
  ++idleTicket;
  desired = { ...selection };
  status('切换中');
  try {
    const scene = await library.prepare(selection);
    if (version !== generation) return;
    stage.install(scene);
    current = { ...selection };
    desired = { ...current };
    selected = slot;
    scope = 'related';
    library.trim(scene.textures);
    message.hidden = true;
    $('poster').hidden = true;
    paintCards();
    updateParams();
    status('实时');
    $('shuffle').disabled = false;
    if (!initial)
      announce(
        slot ? slotBy(slot).label + '已切换为' + library.options.get(current[slot]).name : '已随机拼装角色',
      );
    prefetch();
  } catch (error) {
    if (version !== generation) return;
    desired = current ? { ...current } : null;
    status('载入失败');
    note(current ? '部件载入失败，已有搭配已保留。' : '角色暂时无法载入。', () =>
      apply(selection, slot, initial),
    );
    console.error(error);
  }
}
function cycle(id, direction) {
  if (!desired) return;
  const slot = slotBy(id);
  const option = nextOption(slot, desired[id], direction);
  void apply(withOption(manifest.slots, desired, id, option), id);
}
async function boot() {
  try {
    manifest = await readJSON('manifest.json');
    const families = new Set(manifest.slots.flatMap((slot) => slot.options.map((o) => o.family)));
    $('live2d-credit').hidden = !['mao', 'haru', 'hibiki'].some((f) => families.has(f));
    const image = $('poster');
    image.src = new URL(manifest.poster, rigBase);
    image.hidden = false;
    message.hidden = true;
    const [core, engine] = await Promise.all([
      readJSON(manifest.core),
      import(new URL(manifest.engine, rigBase)),
    ]);
    library = new PackLibrary(manifest, core, engine.poseEvaluator);
    stage = new Stage(canvas, library);
    values = Object.fromEntries(manifest.parameters.map((p) => [p.id, p.defaultValue]));
    buildCards();
    await apply(manifest.initial, null, true);
  } catch (error) {
    status('未就绪');
    note('模型包暂时无法载入。', boot);
    console.error(error);
  }
}
$('shuffle').addEventListener('click', () => {
  if (desired) void apply(pickLook(manifest.slots, desired), null);
});
$('all').onclick = () => {
  scope = 'all';
  updateParams();
};
$('related').onclick = () => {
  scope = 'related';
  updateParams();
};
$('reset').onclick = () => {
  if (!stage) return;
  values = { ...stage.defaults };
  stage.setValues(values);
  for (const [id, row] of rows) setRange(row, values[id]);
  announce('已重置全部模型参数');
};
$('grid').onclick = () => {
  const on = surface.classList.toggle('has-grid');
  $('grid').setAttribute('aria-pressed', String(on));
};
document.querySelectorAll('[data-view]').forEach(
  (b) =>
    (b.onclick = () => {
      stage?.setView(b.dataset.view);
      document
        .querySelectorAll('[data-view]')
        .forEach((k) => k.setAttribute('aria-pressed', String(k === b)));
    }),
);
const panel = $('stage-panel');
function fullscreenState() {
  const on = document.fullscreenElement === panel || panel.classList.contains('enlarged');
  const b = $('fullscreen');
  b.setAttribute('aria-label', on ? '还原舞台' : '放大舞台');
  b.title = b.getAttribute('aria-label');
  b.innerHTML = svg(on ? 'compress' : 'expand');
}
$('fullscreen').onclick = async () => {
  if (document.fullscreenElement) {
    await document.exitFullscreen();
  } else if (panel.classList.contains('enlarged')) panel.classList.remove('enlarged');
  else {
    try {
      if (!panel.requestFullscreen) throw Error();
      await panel.requestFullscreen();
    } catch {
      panel.classList.add('enlarged');
    }
  }
  fullscreenState();
};
document.addEventListener('fullscreenchange', fullscreenState);
function openPicker(id) {
  if (!current) return;
  focusSlot(id);
  const slot = slotBy(id),
    box = $('options');
  box.replaceChildren();
  $('picker-title').textContent = '选择' + slot.label;
  for (const option of slot.options) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'option';
    b.setAttribute('aria-pressed', String(current[id] === option.id));
    b.setAttribute('aria-label', option.name);
    b.append(swatch(option, true));
    const text = document.createElement('span');
    text.textContent = option.name;
    b.append(text);
    b.onclick = () => {
      $('picker').close();
      void apply(withOption(manifest.slots, desired, id, option.id), id);
    };
    box.append(b);
  }
  $('picker').showModal();
}
$('help').onclick = () => $('guide').showModal();
for (const dialog of document.querySelectorAll('dialog')) {
  dialog.querySelector('[data-close]').onclick = () => dialog.close();
  dialog.addEventListener('click', (e) => {
    const r = dialog.getBoundingClientRect();
    if (
      e.target === dialog &&
      (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom)
    )
      dialog.close();
  });
}
const cardStrip = $('cards');
function scrollButtons() {
  const max = cardStrip.scrollWidth - cardStrip.clientWidth;
  $('left').disabled = cardStrip.scrollLeft < 2;
  $('right').disabled = cardStrip.scrollLeft >= max - 2;
}
const scrollCards = (direction) => {
  cardStrip.scrollBy({
    left: direction * cardStrip.clientWidth * 0.7,
    behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth',
  });
};
$('left').onclick = () => scrollCards(-1);
$('right').onclick = () => scrollCards(1);
cardStrip.addEventListener('scroll', scrollButtons, { passive: true });
new ResizeObserver(scrollButtons).observe(cardStrip);
let gesture = null,
  hoverFrame = 0,
  pendingPointer;
const hover = $('hover-label');
function updateHover(e) {
  if (!stage?.scene || gesture || e.pointerType !== 'mouse') {
    hover.hidden = true;
    return;
  }
  const slot = stage.hit(e.clientX, e.clientY);
  canvas.style.cursor = slot ? 'pointer' : 'default';
  if (!slot) {
    hover.hidden = true;
    return;
  }
  const r = surface.getBoundingClientRect();
  hover.textContent = slotBy(slot).label + ' · ' + library.options.get(current[slot]).name;
  hover.hidden = false;
  hover.style.left = Math.max(5, Math.min(r.width - hover.offsetWidth - 5, e.clientX - r.left + 14)) + 'px';
  hover.style.top = Math.max(4, Math.min(r.height - 30, e.clientY - r.top + 14)) + 'px';
}
canvas.addEventListener('pointerdown', (e) => {
  if (!current || !e.isPrimary || e.button !== 0) return;
  const slot = stage.hit(e.clientX, e.clientY);
  if (!slot) return;
  gesture = { id: e.pointerId, x: e.clientX, y: e.clientY, slot };
  hover.hidden = true;
  canvas.setPointerCapture(e.pointerId);
});
canvas.addEventListener('pointermove', (e) => {
  if (gesture) {
    canvas.style.cursor = 'ew-resize';
    return;
  }
  pendingPointer = e;
  if (!hoverFrame)
    hoverFrame = requestAnimationFrame(() => {
      hoverFrame = 0;
      if (pendingPointer) updateHover(pendingPointer);
    });
});
canvas.addEventListener('pointerup', (e) => {
  if (!gesture || gesture.id !== e.pointerId) return;
  const g = gesture;
  gesture = null;
  if (canvas.hasPointerCapture(e.pointerId)) canvas.releasePointerCapture(e.pointerId);
  const dx = e.clientX - g.x,
    dy = e.clientY - g.y,
    dir = slideDirection(dx, dy);
  if (dir) cycle(g.slot, dir);
  else if (Math.hypot(dx, dy) < 10) cycle(g.slot, 1);
  canvas.style.cursor = 'pointer';
});
for (const ev of ['pointercancel', 'lostpointercapture'])
  canvas.addEventListener(ev, (e) => {
    if (gesture?.id === e.pointerId) gesture = null;
  });
canvas.addEventListener('pointerleave', () => {
  pendingPointer = null;
  hover.hidden = true;
});
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && panel.classList.contains('enlarged')) {
    panel.classList.remove('enlarged');
    fullscreenState();
  }
  if (
    e.ctrlKey ||
    e.metaKey ||
    e.altKey ||
    e.repeat ||
    document.querySelector('dialog[open]') ||
    /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName)
  )
    return;
  if (e.key.toLowerCase() === 'r') {
    e.preventDefault();
    $('shuffle').click();
  }
  if (e.key === '?') $('guide').showModal();
  if (e.target === canvas && ['ArrowLeft', 'ArrowRight'].includes(e.key)) {
    e.preventDefault();
    cycle(selected || 'hair', e.key === 'ArrowLeft' ? -1 : 1);
  }
});
boot();
