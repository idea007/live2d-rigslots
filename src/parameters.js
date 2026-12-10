import { createParameterPad } from './parameter-pad.js';
import { parameterName, setText, t } from './i18n.js';

function category(id) {
  if (id.startsWith('ParamAngle')) return 'headPose';
  if (/^Param(Eye|Brow|Mouth|Cheek)/.test(id)) return 'expression';
  if (/^Param(Hair|Ribbon)/.test(id)) return 'hairAndAccessories';
  return 'bodyMotion';
}

function parameterPairs(parameters, combines) {
  const byId = new Map(parameters.map((parameter) => [parameter.id, parameter]));
  const pairs = new Map();
  for (const { primaryParamId, secondaryParamId } of combines) {
    const primary = byId.get(primaryParamId),
      secondary = byId.get(secondaryParamId);
    if (!primary || !secondary || primary === secondary || pairs.has(primary.id) || pairs.has(secondary.id))
      continue;
    const pair = [primary, secondary];
    pairs.set(primary.id, pair);
    pairs.set(secondary.id, pair);
  }
  return pairs;
}

function collectKeyValues(graph) {
  const keys = new Map();
  function add(id, value) {
    if (!id || !Number.isFinite(value)) return;
    const values = keys.get(id) ?? new Set();
    values.add(value);
    keys.set(id, values);
  }
  for (const node of Object.values(graph)) {
    const bindings = [node.binding, ...(node.bindings || []), node.mesh?.binding, ...(node.mesh?.bindings || [])];
    for (const binding of bindings) {
      for (const key of binding?.keyframes || []) add(binding.parameterId, key.value);
      const combine = binding?.combine2D;
      for (const cell of combine?.cells || []) {
        add(combine.primaryParamId, cell.primaryValue);
        add(combine.secondaryParamId, cell.secondaryValue);
      }
    }
  }
  return keys;
}

function createSlider(parameter, onInput) {
  const { id, min, max } = parameter,
    row = document.createElement('label'),
    header = document.createElement('span'),
    name = document.createElement('span'),
    output = document.createElement('output'),
    input = document.createElement('input');
  row.className = 'param-row';
  header.className = 'param-name';
  input.className = 'range';
  input.type = 'range';
  input.id = 'range-' + id;
  input.title = id;
  input.min = min;
  input.max = max;
  input.step = max - min > 5 ? '0.1' : '0.01';
  input.disabled = true;
  output.setAttribute('for', input.id);
  header.append(name, output);
  row.append(header, input);

  function setValues(values) {
    if (!Object.hasOwn(values, id)) return;
    const value = values[id];
    input.value = value;
    output.textContent = Number(value.toFixed(2)).toString();
    input.style.setProperty('--p', (max > min ? ((value - min) / (max - min)) * 100 : 0) + '%');
  }
  input.addEventListener('input', () => {
    const values = { [id]: input.valueAsNumber };
    setValues(values);
    onInput(values);
  });
  return {
    row,
    setValues,
    localize() {
      name.textContent = parameterName(parameter);
      input.setAttribute('aria-label', name.textContent);
      if (row.classList.contains('unbound')) row.title = t('unboundParameter');
    },
    setBindings(active) {
      const bound = active.has(id);
      input.disabled = !bound || max <= min;
      row.classList.toggle('unbound', !bound);
      row.title = bound ? '' : t('unboundParameter');
    },
  };
}

export function renderParameters(root, parameters, combines, values, onInput) {
  root.replaceChildren();
  const pairs = parameterPairs(parameters, combines),
    controls = [],
    entries = parameters.filter((p) => !pairs.has(p.id) || pairs.get(p.id)[0] === p);
  const order = ['headPose', 'expression', 'bodyMotion', 'hairAndAccessories'];
  for (const group of order) {
    const groupEntries = entries.filter((p) => category(p.id) === group);
    if (!groupEntries.length) continue;
    const section = document.createElement('section');
    section.className = 'param-group';
    const heading = document.createElement('h3');
    setText(heading, group);
    section.append(heading);
    for (const p of groupEntries) {
      const pair = pairs.get(p.id);
      const control = pair ? createParameterPad(pair, onInput) : createSlider(p, onInput);
      control.localize();
      control.setValues(values);
      controls.push(control);
      section.append(control.row);
    }
    root.append(section);
  }
  if (!controls.length) {
    const empty = document.createElement('span');
    setText(empty, 'noParameters');
    root.append(empty);
  }
  return {
    localize() {
      for (const control of controls) control.localize();
    },
    setValues(nextValues) {
      for (const control of controls) control.setValues(nextValues);
    },
    setBindings(active, graph) {
      const keys = pairs.size ? collectKeyValues(graph) : new Map();
      for (const control of controls) control.setBindings(active, keys);
    },
  };
}
