import { clampParameter } from './model.js';
import { parameterName, t } from './i18n.js';

function percent(parameter, value) {
  const span = parameter.max - parameter.min;
  return span > 0 ? ((value - parameter.min) / span) * 100 : 50;
}

function valueAt(parameter, ratio) {
  if (ratio <= 0) return parameter.min;
  if (ratio >= 1) return parameter.max;
  return Number((parameter.min + (parameter.max - parameter.min) * ratio).toFixed(3));
}

function gridStops(parameter, keys) {
  const { id, min, max, defaultValue } = parameter;
  const values = new Set([min, defaultValue, max, ...(keys.get(id) ?? [])]);
  if (values.size === 2) values.add((min + max) / 2);
  return [...values].filter((value) => value >= min && value <= max);
}

function drawGrid(grid, primary, secondary, keys) {
  const xStops = gridStops(primary, keys),
    yStops = gridStops(secondary, keys),
    marks = document.createDocumentFragment();
  for (const value of xStops) {
    if (value === primary.min || value === primary.max) continue;
    const line = document.createElement('span');
    line.className = 'param-grid-x';
    line.style.left = percent(primary, value) + '%';
    marks.append(line);
  }
  for (const value of yStops) {
    if (value === secondary.min || value === secondary.max) continue;
    const line = document.createElement('span');
    line.className = 'param-grid-y';
    line.style.top = 100 - percent(secondary, value) + '%';
    marks.append(line);
  }
  for (const x of xStops) {
    for (const y of yStops) {
      const point = document.createElement('span');
      point.className = 'param-grid-point';
      point.dataset.x = x;
      point.dataset.y = y;
      point.style.left = percent(primary, x) + '%';
      point.style.top = 100 - percent(secondary, y) + '%';
      marks.append(point);
    }
  }
  grid.replaceChildren(marks);
}

export function createParameterPad([primary, secondary], onInput) {
  const row = document.createElement('div'),
    pad = document.createElement('div'),
    plot = document.createElement('div'),
    grid = document.createElement('div'),
    marker = document.createElement('span');
  row.className = 'param-row param-pair';
  row.setAttribute('role', 'group');
  pad.className = 'param-pad';
  pad.setAttribute('aria-hidden', 'true');
  plot.className = 'param-plot';
  grid.className = 'param-grid';
  marker.className = 'param-marker';
  plot.append(grid, marker);
  pad.append(plot);

  const axes = [primary, secondary].map((parameter) => {
    const label = document.createElement('label'),
      input = document.createElement('input');
    label.className = 'param-axis-name';
    label.htmlFor = 'value-' + parameter.id;
    input.id = label.htmlFor;
    input.className = 'param-number';
    input.type = 'number';
    input.min = parameter.min;
    input.max = parameter.max;
    input.step = 'any';
    input.disabled = true;
    input.title = parameter.id;
    input.addEventListener('change', () => commit({ [parameter.id]: input.valueAsNumber }));
    input.addEventListener('keydown', (event) => {
      if (event.key === 'Enter') input.blur();
    });
    row.append(label, input);
    return { parameter, label, input, value: parameter.defaultValue };
  });
  row.append(pad);

  function setValues(values) {
    if (!Object.hasOwn(values, primary.id) && !Object.hasOwn(values, secondary.id)) return;
    for (const axis of axes) {
      const id = axis.parameter.id;
      if (Object.hasOwn(values, id)) {
        axis.value = values[id];
        axis.input.value = axis.value;
      }
    }
    marker.style.left = percent(primary, axes[0].value) + '%';
    marker.style.top = 100 - percent(secondary, axes[1].value) + '%';
  }

  function commit(proposed) {
    const changes = {};
    for (const { parameter, input, value } of axes) {
      if (input.disabled || !Object.hasOwn(proposed, parameter.id)) continue;
      const next = proposed[parameter.id];
      changes[parameter.id] = clampParameter(parameter, Number.isFinite(next) ? next : value);
    }
    setValues(changes);
    onInput(changes);
  }

  function move(event) {
    const rect = plot.getBoundingClientRect();
    if (!(rect.width && rect.height)) return;
    commit({
      [primary.id]: valueAt(primary, (event.clientX - rect.left) / rect.width),
      [secondary.id]: valueAt(secondary, 1 - (event.clientY - rect.top) / rect.height),
    });
  }

  pad.addEventListener('pointerdown', (event) => {
    if (event.button !== 0 || !event.isPrimary || axes.every(({ input }) => input.disabled)) return;
    pad.setPointerCapture(event.pointerId);
    const { x, y } = event.target.dataset;
    if (x !== undefined && y !== undefined) commit({ [primary.id]: Number(x), [secondary.id]: Number(y) });
    else move(event);
  });
  pad.addEventListener('pointermove', (event) => {
    if (pad.hasPointerCapture(event.pointerId)) move(event);
  });

  return {
    row,
    setValues,
    localize() {
      for (const { parameter, label, input } of axes) {
        label.textContent = parameterName(parameter);
        if (label.classList.contains('unbound')) input.title = t('unboundParameter');
      }
      const names = { x: axes[0].label.textContent, y: axes[1].label.textContent };
      row.setAttribute('aria-label', t('parameterPair', names));
      pad.title = t('parameterAxes', names);
    },
    setBindings(active, keys) {
      for (const { parameter, label, input } of axes) {
        const bound = active.has(parameter.id);
        input.disabled = !bound || parameter.max <= parameter.min;
        label.classList.toggle('unbound', !bound);
        input.title = bound ? parameter.id : t('unboundParameter');
      }
      pad.classList.toggle('unbound', axes.every(({ input }) => input.disabled));
      drawGrid(grid, primary, secondary, keys);
    },
  };
}
