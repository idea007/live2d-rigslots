export function boundsOf(layers) {
  let left = Infinity,
    top = Infinity,
    right = -Infinity,
    bottom = -Infinity;
  for (const { neutral } of layers)
    for (let i = 0; i < neutral.length; i += 2) {
      left = Math.min(left, neutral[i]);
      top = Math.min(top, neutral[i + 1]);
      right = Math.max(right, neutral[i]);
      bottom = Math.max(bottom, neutral[i + 1]);
    }
  return [left, top, right, bottom];
}

export function faceAnchorOf(layers) {
  const visible = layers.filter((layer) => layer.opacity > 0),
    silhouette = visible.filter((layer) => !layer.masks.length);
  // Clipped details can have meshes that extend beyond the face silhouette.
  const [left, top, right, bottom] = boundsOf(silhouette.length ? silhouette : visible);
  if (right > left && bottom > top) return { x: (left + right) / 2, y: bottom };
  return null;
}

export function boundsRelativeToAnchors([left, top, right, bottom], anchors) {
  const xs = anchors.map((anchor) => anchor.x),
    ys = anchors.map((anchor) => anchor.y);
  return [
    left - Math.max(...xs),
    top - Math.max(...ys),
    right - Math.min(...xs),
    bottom - Math.min(...ys),
  ];
}

export function stageCamera(view, aspect, anchor, portraitHeight, [left, top, right, bottom]) {
  const full = view === 'full',
    anchorY = full ? 0.25 : 0.5;
  const height = full
    ? Math.max((2 * Math.max(-left, right)) / aspect, -top / anchorY, bottom / (1 - anchorY)) * 1.05
    : portraitHeight;
  const width = height * aspect;
  return { x: anchor.x - width / 2, y: anchor.y - height * anchorY, w: width, h: height };
}
