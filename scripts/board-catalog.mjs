const definitions = [
  ['hair', '发型'],
  ['eyes', '眼睛'],
  ['brows', '眉毛'],
  ['mouth', '嘴巴'],
  ['face', '脸型'],
  ['body', '身体'],
  ['accessory', '头饰'],
  ['ears', '耳部'],
  ['nose', '鼻子'],
];

const families = {
  原版: 'original',
  Mao: 'mao',
  Haru: 'haru',
  Hibiki: 'hibiki',
  '7-2-02': 'model-7202',
  '7-6-01': 'model-7601',
  Avatar: 'avatar',
};
const labels = {
  original: '原版',
  mao: 'Mao',
  haru: 'Haru',
  hibiki: 'Hibiki',
  'model-7202': '7-2-02',
  'model-7601': '7-6-01',
  avatar: 'Avatar',
};
const categories = {
  眼睛: 'eyes',
  眉毛: 'brows',
  鼻子: 'nose',
  嘴巴: 'mouth',
  身体: 'body',
  耳朵: 'ears',
  '耳部（耳机）': 'ears',
  脸: 'face',
  脸颊: 'face',
  发型: 'hair',
  后发: 'hair',
  发影: 'hair',
  脸后侧发: 'hair',
  两侧后发: 'hair',
  '头饰（发绳）': 'accessory',
  '头饰（双尾发扣）': 'accessory',
  帽子: 'accessory',
  帽檐背面: 'accessory',
  发卡: 'accessory',
  耳饰: 'accessory',
};
const ornamentLabels = { mao: '帽子', original: '发卡', haru: '发绳' };
const removedFamilies = new Set(['hiyori', 'miara', 'miku']);
const removedOptions = new Set(['hair-model-7202', 'accessory-haru']);

export function isRemovedFamily(family) {
  return typeof family === 'string' && removedFamilies.has(family.toLowerCase());
}

export function isRemovedOption({ id, family }) {
  return removedOptions.has(id) || isRemovedFamily(family);
}

export function makeCatalog(nodes, rootId, include) {
  const slots = definitions.map(([id, label]) => ({ id, label, options: [] }));
  const byId = new Map(slots.map((s) => [s.id, s]));
  const options = new Map();
  function add(slotId, source, family, name, root) {
    const key = slotId + '-' + source;
    if (isRemovedOption({ id: key, family })) return;
    if (!options.has(key)) {
      const option = { id: key, family, name, roots: [] };
      byId.get(slotId).options.push(option);
      options.set(key, option);
    }
    if (root) options.get(key).roots.push(root);
  }
  add('accessory', 'none', 'none', '无头饰', null);
  function walk(id) {
    const node = nodes[id];
    if (!node) throw new Error('分组引用了不存在的图层');
    const [role, source] = node.name.split(/\s+·\s+/u);
    if (isRemovedFamily(source)) return;
    const family = families[source],
      slot = categories[role];
    if (family && slot) {
      if (include.size && !include.has(family)) return;
      if (role === '身体' && family === 'haru') {
        for (const outfitId of node.children) {
          const outfit = nodes[outfitId];
          for (const poseId of outfit.children) {
            const pose = nodes[poseId];
            const suffix =
              (outfit.name === '制服' ? '-school' : '') + (pose.name === '交叉抱臂' ? '-fold' : '');
            add(slot, family + suffix, family, 'Haru · ' + outfit.name + ' / ' + pose.name, pose.id);
          }
        }
      } else if (role === '眉毛' && family === 'avatar') {
        node.children.forEach((k, i) =>
          add(slot, family + '-' + i, family, nodes[k].name.replace('眉毛 · ', ''), k),
        );
      } else {
        const name =
          slot === 'accessory' ? labels[family] + ' · ' + (ornamentLabels[family] || role) : labels[family];
        add(slot, family, family, name, id);
      }
      return;
    }
    if (node.type !== 'image') node.children.forEach(walk);
  }
  walk(rootId);
  for (const slot of slots) {
    if (!slot.options.length) throw new Error('所选素材缺少可用部件：' + slot.label);
    slot.options.sort((a, b) => a.name.localeCompare(b.name, 'zh-CN', { numeric: true }));
  }
  return slots;
}
