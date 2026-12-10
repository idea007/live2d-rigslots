import { applyIcons, svg } from './icons.js';
import {
  PackLibrary,
  readJSON,
  rigBase,
  nextOption,
  withOption,
  pickLook,
  slideDirection,
} from './model.js';
import { Stage } from './stage.js';
import { renderParameters } from './parameters.js';
import { MotionPreview } from './motion.js';
import { optionName, setText, slotName, t } from './i18n.js';
import { initPreferences } from './preferences.js';

const $ = (id) => document.getElementById(id);
applyIcons();
let manifest,
  library,
  stage,
  parameterPanel,
  motion,
  current,
  desired,
  selected = null,
  generation = 0;
const groups = new Map(),
  surface = $('surface'),
  canvas = $('stage'),
  params = $('params'),
  message = $('stage-message');
const motionButtons = { breath: $('motion-breath'), random: $('motion-random') };
const slotBy = (id) => manifest.slots.find((s) => s.id === id);
const announce = (text) => {
  $('announcer').textContent = text;
};
function status(key) {
  setText($('status-label'), key);
}
function note(key, again) {
  const copy = document.createElement('span');
  setText(copy, key);
  message.replaceChildren(copy);
  message.hidden = false;
  if (again) {
    const b = document.createElement('button');
    b.type = 'button';
    setText(b, 'retry');
    b.onclick = again;
    message.append(b);
  }
}
function swatch(option) {
  const box = document.createElement('span');
  box.className = 'swatch';
  if (option.thumb) {
    const img = new Image();
    img.alt = '';
    img.decoding = 'async';
    img.loading = 'lazy';
    img.src = new URL(option.thumb, rigBase);
    box.append(img);
  } else box.innerHTML = svg('none');
  return box;
}
function buildLibrary() {
  const root = $('component-groups');
  root.replaceChildren();
  groups.clear();
  for (const slot of manifest.slots) {
    const details = document.createElement('details'),
      summary = document.createElement('summary'),
      title = document.createElement('strong'),
      currentName = document.createElement('small'),
      options = document.createElement('div'),
      buttons = new Map();
    details.className = 'component-group';
    details.dataset.slot = slot.id;
    details.open = slot.id === 'hair';
    summary.className = 'component-summary';
    summary.append(title, currentName);
    summary.insertAdjacentHTML('beforeend', svg('right'));
    summary.addEventListener('click', () => {
      if (current && !details.open) {
        selected = slot.id;
        paintLibrary();
      }
    });
    options.className = 'component-options';
    for (const option of slot.options) {
      const button = document.createElement('button'),
        label = document.createElement('span');
      button.type = 'button';
      button.className = 'option';
      button.setAttribute('aria-pressed', 'false');
      button.append(swatch(option), label);
      button.addEventListener('click', () => {
        if (current) void apply(withOption(manifest.slots, desired, slot.id, option.id), slot.id);
      });
      options.append(button);
      buttons.set(option.id, button);
    }
    details.append(summary, options);
    root.append(details);
    groups.set(slot.id, { details, summary, title, currentName, buttons, optionId: null });
  }
  localizeLibrary();
}
function localizeLibrary() {
  if (!groups.size) return;
  for (const slot of manifest.slots) {
    const group = groups.get(slot.id);
    group.title.textContent = slotName(slot);
    for (const option of slot.options) {
      const button = group.buttons.get(option.id),
        name = optionName(option);
      button.setAttribute('aria-label', name);
      button.lastElementChild.textContent = name;
    }
  }
  $('slot-count').textContent = t('slotCount', { count: manifest.slots.length });
  if (current) paintLibrary();
}
function describeLook() {
  const families = new Set(
    Object.values(current)
      .map((id) => library.options.get(id).family)
      .filter((s) => s !== 'none'),
  );
  const body = library.options.get(current.body);
  if (families.size === 1) return optionName(body).split(' · ')[0];
  return t('mixedLook');
}
function paintLibrary() {
  for (const slot of manifest.slots) {
    const group = groups.get(slot.id),
      opt = library.options.get(current[slot.id]);
    group.details.classList.toggle('current', selected === slot.id);
    if (group.optionId !== opt.id) {
      group.buttons.get(group.optionId)?.setAttribute('aria-pressed', 'false');
      group.buttons.get(opt.id).setAttribute('aria-pressed', 'true');
      group.optionId = opt.id;
    }
    const name = optionName(opt);
    group.summary.setAttribute('aria-label', t('selection', { slot: slotName(slot), option: name }));
    group.currentName.textContent = name;
    group.currentName.title = name;
  }
  $('look-name').textContent = describeLook();
}
function paintPose(values) {
  const changes = {};
  for (const [id, value] of Object.entries(values)) {
    if (stage.values[id] !== value) changes[id] = value;
  }
  if (!Object.keys(changes).length) return;
  stage.setValues(values);
  parameterPanel.setValues(changes);
}
function paintMotionButtons() {
  for (const [mode, button] of Object.entries(motionButtons)) {
    button.disabled = !motion.isAvailable(mode);
    button.setAttribute('aria-pressed', String(motion.isEnabled(mode)));
  }
}
let parameterPointer = null,
  manualHold = 0;
function updateMotionPause() {
  const field = document.activeElement,
    editingNumber = params.contains(field) && field.matches('.param-number');
  motion?.setPaused(document.hidden || parameterPointer !== null || manualHold !== 0 || editingNumber);
}
function holdMotion() {
  clearTimeout(manualHold);
  manualHold = setTimeout(() => {
    manualHold = 0;
    updateMotionPause();
  }, 240);
  updateMotionPause();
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
  status('switching');
  try {
    const scene = await library.prepare(selection);
    if (version !== generation) return;
    stage.install(scene);
    current = { ...selection };
    desired = { ...current };
    selected = slot;
    library.trim(scene.textures);
    message.hidden = true;
    $('poster').hidden = true;
    paintLibrary();
    const active = new Set(Object.values(current).flatMap((id) => library.options.get(id).params));
    parameterPanel.setBindings(active, scene.graph);
    motion.setActive(active);
    paintMotionButtons();
    status('live');
    paintStageTarget();
    $('shuffle').disabled = false;
    if (!initial)
      announce(
        slot
          ? t('changePart', { slot: slotName(slotBy(slot)), option: optionName(library.options.get(current[slot])) })
          : t('shuffled'),
      );
    prefetch();
  } catch (error) {
    if (version !== generation) return;
    desired = current ? { ...current } : null;
    status('loadFailed');
    note(current ? 'partLoadFailed' : 'characterLoadFailed', () =>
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
    stage = new Stage(canvas, library, paintStageTarget);
    parameterPanel = renderParameters(
      params,
      manifest.parameters,
      core.model.boardsByFrameId[core.frame]?.parameterCombines ?? [],
      stage.defaults,
      (changes) => {
        holdMotion();
        motion.setManual(changes);
      },
    );
    motion = new MotionPreview(manifest.parameters, stage.defaults, paintPose);
    updateMotionPause();
    $('param-count').textContent = t('parameterCount', { count: manifest.parameters.length });
    buildLibrary();
    await apply(manifest.initial, null, true);
  } catch (error) {
    status('notReady');
    note('packLoadFailed', boot);
    console.error(error);
  }
}
$('shuffle').addEventListener('click', () => {
  if (desired) void apply(pickLook(manifest.slots, desired), null);
});
for (const [mode, button] of Object.entries(motionButtons)) {
  button.onclick = () => {
    motion.toggle(mode);
    paintMotionButtons();
  };
}
params.addEventListener('pointerdown', (event) => {
  if (parameterPointer !== null || !event.isPrimary || event.button !== 0) return;
  if (!event.target.closest('input:enabled, .param-pad:not(.unbound)')) return;
  parameterPointer = event.pointerId;
  updateMotionPause();
}, true);
for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) {
  document.addEventListener(type, (event) => {
    if (parameterPointer !== event.pointerId) return;
    parameterPointer = null;
    holdMotion();
  });
}
window.addEventListener('blur', () => {
  if (parameterPointer === null) return;
  parameterPointer = null;
  updateMotionPause();
});
params.addEventListener('focusin', updateMotionPause);
params.addEventListener('focusout', () => queueMicrotask(updateMotionPause));
params.addEventListener('keydown', (event) => {
  if (!event.target.matches('.range:enabled')) return;
  if (['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home', 'End', 'PageUp', 'PageDown'].includes(event.key))
    holdMotion();
});
document.addEventListener('visibilitychange', updateMotionPause);
$('reset').onclick = () => {
  if (!motion) return;
  motion.reset();
  parameterPanel.setValues(stage.defaults);
  paintMotionButtons();
  announce(t('resetDone'));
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
  const label = t(on ? 'restoreStage' : 'expandStage');
  b.setAttribute('aria-label', label);
  b.title = label;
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
let gesture = null,
  hoverFrame = 0,
  pointer = null;
const hover = $('hover-label'),
  outline = $('stage-outline'),
  clickTolerance = 10;
function paintOutline(box, viewport) {
  if (!box) {
    outline.hidden = true;
    return;
  }
  const padding = 5,
    inset = 3,
    left = Math.max(inset, box.left - padding),
    top = Math.max(inset, box.top - padding),
    right = Math.min(viewport.width - inset, box.right + padding),
    bottom = Math.min(viewport.height - inset, box.bottom + padding);
  outline.hidden = right <= left || bottom <= top;
  if (outline.hidden) return;
  outline.classList.toggle('dragging', Boolean(gesture));
  outline.style.left = left + 'px';
  outline.style.top = top + 'px';
  outline.style.width = right - left + 'px';
  outline.style.height = bottom - top + 'px';
}
function paintStageTarget() {
  const slot = gesture?.slot ?? (current && pointer && stage.hit(pointer.clientX, pointer.clientY));
  canvas.style.cursor = gesture ? 'ew-resize' : slot ? 'pointer' : '';
  hover.hidden = !slot || Boolean(gesture);
  if (!slot) {
    outline.hidden = true;
    return;
  }
  const r = surface.getBoundingClientRect();
  paintOutline(stage.slotBounds(slot, r), r);
  if (hover.hidden) return;
  hover.textContent = slotName(slotBy(slot)) + ' · ' + optionName(library.options.get(current[slot]));
  hover.style.left = Math.max(5, Math.min(r.width - hover.offsetWidth - 5, pointer.clientX - r.left + 14)) + 'px';
  hover.style.top = Math.max(4, Math.min(r.height - 30, pointer.clientY - r.top + 14)) + 'px';
}
canvas.addEventListener('pointerdown', (e) => {
  if (!current || gesture || !e.isPrimary || e.button !== 0) return;
  const slot = stage.hit(e.clientX, e.clientY);
  if (!slot) return;
  gesture = { id: e.pointerId, x: e.clientX, y: e.clientY, slot, moved: false };
  pointer = null;
  canvas.setPointerCapture(e.pointerId);
  paintStageTarget();
});
canvas.addEventListener('pointermove', (e) => {
  if (gesture) {
    if (gesture.id !== e.pointerId) return;
    const dx = e.clientX - gesture.x,
      dy = e.clientY - gesture.y;
    gesture.moved ||= Math.hypot(dx, dy) >= clickTolerance;
    stage.setDrag(gesture.slot, slideDirection(dx, dy, clickTolerance) ? dx : 0);
    return;
  }
  if (e.pointerType !== 'mouse') return;
  pointer = e;
  if (!hoverFrame)
    hoverFrame = requestAnimationFrame(() => {
      hoverFrame = 0;
      paintStageTarget();
    });
});
function finishGesture(e) {
  if (gesture?.id !== e.pointerId) return;
  const { x, y, slot, moved } = gesture;
  gesture = null;
  stage.setDrag(null, 0);
  const released = e.type === 'pointerup';
  pointer = released && e.pointerType === 'mouse' ? e : null;
  paintStageTarget();
  if (!released) return;
  const dx = e.clientX - x,
    dy = e.clientY - y,
    dir = slideDirection(dx, dy);
  if (dir) cycle(slot, dir);
  else if (!moved && Math.hypot(dx, dy) < clickTolerance) cycle(slot, 1);
}
for (const ev of ['pointerup', 'pointercancel', 'lostpointercapture'])
  canvas.addEventListener(ev, finishGesture);
canvas.addEventListener('pointerleave', () => {
  pointer = null;
  if (!gesture) paintStageTarget();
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
initPreferences(() => {
  localizeLibrary();
  parameterPanel?.localize();
  if (manifest) $('param-count').textContent = t('parameterCount', { count: manifest.parameters.length });
  fullscreenState();
  paintStageTarget();
  announce('');
});
boot();
