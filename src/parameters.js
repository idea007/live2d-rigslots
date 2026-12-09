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
const common = new Set([
  'ParamAngleX',
  'ParamAngleY',
  'ParamAngleZ',
  'ParamEyeLOpen',
  'ParamEyeROpen',
  'ParamMouthOpenY',
  'ParamBreath',
]);
function category(id) {
  if (id.startsWith('ParamAngle')) return '头部姿态';
  if (/^Param(Eye|Brow|Mouth|Cheek)/.test(id)) return '面部表情';
  if (/^Param(Hair|Ribbon)/.test(id)) return '头发与配饰';
  return '身体动作';
}
const relatedGroup = {
  hair: '头发与配饰',
  accessory: '头发与配饰',
  eyes: '面部表情',
  brows: '面部表情',
  mouth: '面部表情',
  face: '头部姿态',
  ears: '头部姿态',
  nose: '头部姿态',
  body: '身体动作',
};
const display = (v) => Number(v.toFixed(2)).toString();
export function setRange(row, value) {
  row.input.value = value;
  row.output.textContent = display(value);
  row.input.style.setProperty('--p', ((value - row.min) / (row.max - row.min)) * 100 + '%');
}
export function renderParameters(root, parameters, values, selected, option, mode, active, onInput) {
  root.replaceChildren();
  const rows = new Map();
  const subset =
    mode === 'all'
      ? parameters
      : parameters.filter((p) => (selected ? option.params.includes(p.id) : common.has(p.id)));
  const order = ['头部姿态', '面部表情', '身体动作', '头发与配饰'];
  if (selected && mode !== 'all') {
    const first = relatedGroup[selected];
    order.splice(order.indexOf(first), 1);
    order.unshift(first);
  }
  for (const group of order) {
    const entries = subset.filter((p) => category(p.id) === group);
    if (!entries.length) continue;
    const section = document.createElement('section');
    section.className = 'param-group';
    const heading = document.createElement('h3');
    heading.textContent = group;
    section.append(heading);
    for (const p of entries) {
      const label = document.createElement('label');
      label.className = 'param-row';
      const header = document.createElement('span');
      header.className = 'param-name';
      const name = document.createElement('span');
      name.textContent = names[p.id] || p.name;
      const output = document.createElement('output');
      output.setAttribute('for', 'range-' + p.id);
      const input = document.createElement('input');
      input.className = 'range';
      input.type = 'range';
      input.id = 'range-' + p.id;
      input.setAttribute('aria-label', name.textContent);
      input.title = p.id;
      input.min = p.min;
      input.max = p.max;
      input.step = p.max - p.min > 5 ? '0.1' : '0.01';
      input.disabled = !active.has(p.id);
      if (input.disabled) {
        label.title = '当前搭配未绑定此参数';
        label.classList.add('unbound');
      }
      const row = { input, output, min: p.min, max: p.max };
      rows.set(p.id, row);
      setRange(row, values[p.id]);
      input.addEventListener('input', () => {
        const v = Number(input.value);
        setRange(row, v);
        onInput(p, v);
      });
      header.append(name, output);
      label.append(header, input);
      section.append(label);
    }
    root.append(section);
  }
  if (!rows.size) {
    const empty = document.createElement('p');
    empty.className = 'empty';
    empty.textContent = '此款式没有独立参数。可查看全部模型参数。';
    root.append(empty);
  }
  return rows;
}
