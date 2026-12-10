const messages = {
  pageTitle: ['Rigslots Studio · 角色拼装台', 'Rigslots Studio · Character Builder'],
  description: [
    '在 Rigslots 拼装 Live2D 角色，切换发型、五官和服装，实时调节模型参数。',
    'Build a Live2D character in Rigslots. Mix hair, facial features, and outfits, and adjust the rig in real time.',
  ],
  home: ['Rigslots 工作台首页', 'Rigslots home'],
  help: ['操作指南', 'Guide'],
  closeHelp: ['关闭指南', 'Close guide'],
  builder: ['角色拼装台', 'Character Builder'],
  intro: [
    '自由组合发型、五官与服装，在舞台上实时调校你的角色。',
    'Mix hair, facial features, and outfits, then adjust your character live on stage.',
  ],
  shuffle: ['随机组装', 'Shuffle look'],
  stage: ['模型舞台', 'Model stage'],
  loading: ['加载中', 'Loading'],
  switching: ['切换中', 'Switching'],
  live: ['实时', 'Live'],
  loadFailed: ['载入失败', 'Load failed'],
  notReady: ['未就绪', 'Unavailable'],
  grid: ['显示网格', 'Show grid'],
  expandStage: ['放大舞台', 'Expand stage'],
  restoreStage: ['还原舞台', 'Restore stage'],
  stageInstructions: [
    '角色舞台。点击部件换下一款，向左拖动换下一款，向右拖动换上一款。也可以使用组件库。',
    'Character stage. Click a part or drag it left for the next style. Drag right for the previous style. You can also use the parts library.',
  ],
  preparing: ['正在准备角色…', 'Preparing character…'],
  partLoadFailed: ['部件载入失败，已有搭配已保留。', 'That part could not load. Your current look is still on stage.'],
  characterLoadFailed: ['角色暂时无法载入。', 'The character could not load.'],
  packLoadFailed: ['模型包暂时无法载入。', 'The model pack could not load.'],
  retry: ['重试', 'Retry'],
  look: ['当前搭配', 'Current look'],
  mixedLook: ['自由混搭', 'Mixed look'],
  view: ['舞台视图', 'Stage view'],
  halfBody: ['半身', 'Half body'],
  fullBody: ['全身', 'Full body'],
  library: ['组件库', 'Parts library'],
  slotCount: ['{count} 个部位', '{count} parts'],
  selection: ['{slot}，当前 {option}', '{slot}, current {option}'],
  changePart: ['{slot}已切换为{option}', '{slot} changed to {option}'],
  shuffled: ['已随机组装角色', 'Shuffled character look'],
  parameters: ['模型参数', 'Parameters'],
  parameterCount: ['{count} 个参数', '{count} parameters'],
  parameterActions: ['模型参数操作', 'Parameter actions'],
  parameterList: ['可调参数', 'Adjustable parameters'],
  breathe: ['呼吸', 'Breathing'],
  randomMotion: ['随机动作', 'Random motion'],
  resetParameters: ['重置全部参数', 'Reset all parameters'],
  resetDone: ['已重置全部模型参数', 'All model parameters have been reset'],
  headPose: ['头部姿态', 'Head pose'],
  expression: ['面部表情', 'Facial expressions'],
  bodyMotion: ['身体动作', 'Body motion'],
  hairAndAccessories: ['头发与配饰', 'Hair and accessories'],
  unboundParameter: ['当前搭配未绑定此参数', 'The current look does not use this parameter.'],
  parameterPair: ['{x}与{y}', '{x} and {y}'],
  parameterAxes: ['横向调节{x}，纵向调节{y}', 'Drag horizontally for {x} and vertically for {y}.'],
  noParameters: ['此模型没有参数。', 'This model has no parameters.'],
  language: ['语言', 'Language'],
  appearance: ['外观', 'Appearance'],
  light: ['日间', 'Light'],
  dark: ['夜间', 'Dark'],
  shuffleGuide: ['同时抽选各部位，得到一个新的角色搭配。', 'Pick a new combination of parts for your character.'],
  dragTitle: ['点击或左右拖动', 'Click or drag sideways'],
  dragGuide: [
    '悬停或按住部件时会显示边框。点击或向左拖动换下一款，向右拖动换上一款。',
    'Hover over or press a part to see its outline. Click or drag left for the next style, or drag right for the previous style.',
  ],
  partTitle: ['指定款式', 'Choose a style'],
  partGuide: [
    '展开组件库中的部位，点击缩略图换款。被刘海遮住的眉毛和细小的鼻子也可以在这里切换。',
    'Expand a category in the parts library and select a thumbnail. This also works for parts such as eyebrows hidden behind bangs.',
  ],
  adjustTitle: ['调整参数', 'Adjust parameters'],
  adjustGuide: [
    '拖动滑块或二维网格调整姿态，也可以输入数值。「呼吸」和「随机动作」可同时开启，重置会停止预览并恢复默认值。',
    'Drag a slider or a two-axis grid, or enter a value. Use Breathing and Random motion together if you like. Reset stops the preview and restores defaults.',
  ],
  credit: [
    '本演示使用了 Live2D Inc. 版权所有的部分示例数据。素材的使用遵循 Live2D 的条款，演示内容由作者独立制作。',
    'This independently produced demo includes sample data copyrighted by Live2D Inc. The samples are used under Live2D’s terms.',
  ],
  sampleTerms: ['示例素材使用条款', 'Sample data terms'],
};

const slots = {
  hair: 'Hair',
  eyes: 'Eyes',
  brows: 'Eyebrows',
  mouth: 'Mouth',
  face: 'Face shape',
  body: 'Body',
  accessory: 'Headwear',
  ears: 'Ears',
  nose: 'Nose',
};

const options = {
  'accessory-none': 'No headwear',
  'accessory-original': 'Original · Hair clip',
  'accessory-haru': 'Haru · Hair ties',
  'accessory-mao': 'Mao · Hat',
  'body-haru': 'Haru · Dress / Arms down',
  'body-haru-fold': 'Haru · Dress / Arms crossed',
  'body-haru-school': 'Haru · Uniform / Arms down',
  'body-haru-school-fold': 'Haru · Uniform / Arms crossed',
};

const parameters = {
  ParamAngleX: ['水平转头', 'Head turn'],
  ParamAngleY: ['俯仰转头', 'Head pitch'],
  ParamAngleZ: ['头部倾斜', 'Head tilt'],
  ParamEyeLOpen: ['左眼开合', 'Left eye open'],
  ParamEyeROpen: ['右眼开合', 'Right eye open'],
  ParamEyeLSmile: ['左眼微笑', 'Left eye smile'],
  ParamEyeRSmile: ['右眼微笑', 'Right eye smile'],
  ParamEyeBallX: ['视线左右', 'Gaze left/right'],
  ParamEyeBallY: ['视线上下', 'Gaze up/down'],
  ParamBrowLX: ['左眉左右', 'Left brow X'],
  ParamBrowLY: ['左眉高低', 'Left brow height'],
  ParamBrowRX: ['右眉左右', 'Right brow X'],
  ParamBrowRY: ['右眉高低', 'Right brow height'],
  ParamBrowLAngle: ['左眉角度', 'Left brow angle'],
  ParamBrowRAngle: ['右眉角度', 'Right brow angle'],
  ParamBrowLForm: ['左眉形状', 'Left brow shape'],
  ParamBrowRForm: ['右眉形状', 'Right brow shape'],
  ParamMouthForm: ['嘴形', 'Mouth shape'],
  ParamMouthForm2: ['辅助嘴形', 'Secondary mouth shape'],
  ParamMouthOpenY: ['嘴巴开合', 'Mouth open'],
  ParamCheek: ['脸颊', 'Cheek blush'],
  ParamBodyAngleX: ['身体左右', 'Body turn'],
  ParamBodyAngleY: ['身体前后', 'Body pitch'],
  ParamBodyAngleZ: ['身体倾斜', 'Body tilt'],
  ParamBreath: ['呼吸', 'Breathing'],
  ParamHairFront: ['前发摆动', 'Front hair sway'],
  ParamHairSide: ['侧发摆动', 'Side hair sway'],
  ParamHairBack: ['后发摆动', 'Back hair sway'],
  ParamRibbon: ['缎带摆动', 'Ribbon sway'],
  ParamRibbonChange: ['缎带切换', 'Ribbon variant'],
  ParamArmRA: ['右臂旋转', 'Right arm rotation'],
  ParamArmLA: ['左臂旋转', 'Left arm rotation'],
};

let language = 'zh-CN';
const textForLanguage = (pair) => pair[language === 'en' ? 1 : 0];

export function t(key, values) {
  const template = textForLanguage(messages[key]);
  return values ? template.replace(/\{(\w+)\}/g, (_, name) => values[name]) : template;
}

export function slotName(slot) {
  return language === 'en' ? slots[slot.id] ?? slot.label : slot.label;
}

export function optionName(option) {
  if (language !== 'en') return option.name;
  const name = option.name === '原版' ? 'Original' : option.name.replace(/^Avatar 实验 /, 'Avatar Study ');
  return options[option.id] ?? name;
}

export function parameterName(parameter) {
  const pair = parameters[parameter.id];
  return pair ? textForLanguage(pair) : parameter.name || parameter.id;
}

export function setText(element, key) {
  element.dataset.i18n = key;
  element.textContent = t(key);
}

export function setLanguage(next) {
  language = next;
  document.documentElement.lang = language;
  document.title = t('pageTitle');
  document.querySelector('meta[name="description"]').content = t('description');
  for (const element of document.querySelectorAll('[data-i18n]')) {
    element.textContent = t(element.dataset.i18n);
  }
  for (const element of document.querySelectorAll('[data-i18n-label]')) {
    const label = t(element.dataset.i18nLabel);
    element.setAttribute('aria-label', label);
    if (element.hasAttribute('title')) element.title = label;
  }
}
