import { createParameterPad } from './parameter-pad.js';

const names = {
  ParamAngleX: '水平转头',
  ParamAngleY: '俯仰转头',
  ParamAngleZ: '头部倾斜',
  ParamEyeLOpen: '左眼开合',
  ParamEyeROpen: '右眼开合',
  ParamEyeLSmile: '左眼微笑',
  ParamEyeRSmile: '右眼微笑',
  ParamEyeBallX: '视线左右',
  ParamEyeBallY: '视线上下',
  ParamBrowLX: '左眉左右',
  ParamBrowLY: '左眉高低',
  ParamBrowRX: '右眉左右',
  ParamBrowRY: '右眉高低',
  ParamBrowLAngle: '左眉角度',
  ParamBrowRAngle: '右眉角度',
  ParamBrowLForm: '左眉形状',
  ParamBrowRForm: '右眉形状',
  ParamMouthForm: '嘴形',
  ParamMouthForm2: '辅助嘴形',
  ParamMouthOpenY: '嘴巴开合',
  ParamCheek: '脸颊',
  ParamBodyAngleX: '身体左右',
  ParamBodyAngleY: '身体前后',
  ParamBodyAngleZ: '身体倾斜',
  ParamBreath: '呼吸',
  ParamHairFront: '前发摆动',
  ParamHairSide: '侧发摆动',
  ParamHairBack: '后发摆动',
  ParamRibbon: '缎带摆动',
  ParamRibbonChange: '缎带切换',
  ParamArmRA: '右臂旋转',
  ParamArmLA: '左臂旋转',
};
function category(id) {
  if (id.startsWith('ParamAngle')) return '头部姿态';
  if (/^Param(Eye|Brow|Mouth|Cheek)/.test(id)) return '面部表情';
  if (/^Param(Hair|Ribbon)/.test(id)) return '头发与配饰';
  return '身体动作';
}
const nameOf = (parameter) => names[parameter.id] || parameter.name || parameter.id;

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
  name.textContent = nameOf(parameter);
  input.className = 'range';
  input.type = 'range';
  input.id = 'range-' + id;
  input.setAttribute('aria-label', name.textContent);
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
    setBindings(active) {
      const bound = active.has(id);
      input.disabled = !bound || max <= min;
      row.classList.toggle('unbound', !bound);
      row.title = bound ? '' : '当前搭配未绑定此参数';
    },
  };
}

export function renderParameters(root, parameters, combines, values, onInput) {
  root.replaceChildren();
  const pairs = parameterPairs(parameters, combines),
    controls = [],
    entries = parameters.filter((p) => !pairs.has(p.id) || pairs.get(p.id)[0] === p);
  const order = ['头部姿态', '面部表情', '身体动作', '头发与配饰'];
  for (const group of order) {
    const groupEntries = entries.filter((p) => category(p.id) === group);
    if (!groupEntries.length) continue;
    const section = document.createElement('section');
    section.className = 'param-group';
    const heading = document.createElement('h3');
    heading.textContent = group;
    section.append(heading);
    for (const p of groupEntries) {
      const pair = pairs.get(p.id);
      const control = pair ? createParameterPad(pair, nameOf, onInput) : createSlider(p, onInput);
      control.setValues(values);
      controls.push(control);
      section.append(control.row);
    }
    root.append(section);
  }
  if (!controls.length) root.textContent = '此模型没有参数。';
  return {
    setValues(nextValues) {
      for (const control of controls) control.setValues(nextValues);
    },
    setBindings(active, graph) {
      const keys = pairs.size ? collectKeyValues(graph) : new Map();
      for (const control of controls) control.setBindings(active, keys);
    },
  };
}
