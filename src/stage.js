import { createPainter } from './painter.js';
import { boundsOf, boundsRelativeToAnchors, faceAnchorOf, stageCamera } from './framing.js';

function bounds(points) {
  let l = Infinity,
    t = Infinity,
    r = -Infinity,
    b = -Infinity;
  for (let i = 0; i < points.length; i += 2) {
    l = Math.min(l, points[i]);
    r = Math.max(r, points[i]);
    t = Math.min(t, points[i + 1]);
    b = Math.max(b, points[i + 1]);
  }
  return [l, t, r, b];
}
function alphaAt(record, geometry, texture, x, y) {
  const [left, top, right, bottom] = geometry.box;
  if (x < left || x > right || y < top || y > bottom) return 0;
  const p = geometry.xy,
    tris = record.tris,
    uv = record.uv;
  for (let i = 0; i < tris.length; i += 3) {
    const a = tris[i] * 2,
      b = tris[i + 1] * 2,
      c = tris[i + 2] * 2,
      ax = p[b] - p[a],
      ay = p[b + 1] - p[a + 1],
      bx = p[c] - p[a],
      by = p[c + 1] - p[a + 1];
    const det = ax * by - ay * bx;
    if (Math.abs(det) < 1e-8) continue;
    const dx = x - p[a],
      dy = y - p[a + 1],
      v = (dx * by - dy * bx) / det,
      w = (ax * dy - ay * dx) / det,
      u = 1 - v - w;
    if (u < 0 || v < 0 || w < 0) continue;
    const xx = Math.max(
      0,
      Math.min(texture.aw - 1, Math.floor((u * uv[a] + v * uv[b] + w * uv[c]) * texture.aw)),
    );
    const yy = Math.max(
      0,
      Math.min(texture.ah - 1, Math.floor((u * uv[a + 1] + v * uv[b + 1] + w * uv[c + 1]) * texture.ah)),
    );
    const alpha = texture.alpha[yy * texture.aw + xx] / 255;
    if (alpha > 0.12) return alpha * record.opacity;
  }
  return 0;
}
export class Stage {
  constructor(canvas, library, onRender) {
    this.canvas = canvas;
    this.library = library;
    this.onRender = onRender;
    this.painter = createPainter(canvas);
    this.geometry = new Map();
    this.drag = { slot: null, x: 0 };
    this.view = 'portrait';
    this.frame = 0;
    this.defaults = Object.fromEntries(library.manifest.parameters.map((p) => [p.id, p.defaultValue]));
    this.values = { ...this.defaults };
    new ResizeObserver(() => this.schedule()).observe(canvas);
    canvas.addEventListener('webglcontextlost', (e) => {
      e.preventDefault();
      this.lost = true;
    });
    canvas.addEventListener('webglcontextrestored', () => {
      this.lost = false;
      this.painter = createPainter(canvas);
      if (this.scene) this.painter.install(this.scene);
      this.schedule();
    });
  }
  setValues(values) {
    this.values = { ...values };
    this.schedule();
  }
  setView(view) {
    this.view = view;
    this.schedule();
  }
  setDrag(slot, x) {
    if (this.drag.slot === slot && this.drag.x === x) return;
    this.drag = { slot, x };
    this.schedule();
  }
  install(scene) {
    this.painter.install(scene);
    this.scene = scene;
    this.geometry.clear();
    const { focus } = this.library.manifest;
    const face = scene.draw.filter(({ slot }) => slot === 'face').map(({ id }) => scene.records.get(id));
    this.faceAnchor = faceAnchorOf(face) ?? { x: focus.x, y: focus.y + focus.height / 2 };
    this.fullBounds = focus.fullBounds ?? this.legacyFullBounds(scene);
    this.render();
  }
  legacyFullBounds(scene) {
    const frame = scene.graph[this.library.core.frame];
    if (!this.boardBounds && frame?.width > 0 && frame.height > 0 && !frame.rotation) {
      this.boardBounds = boundsRelativeToAnchors(
        [frame.x, frame.y, frame.x + frame.width, frame.y + frame.height],
        [this.faceAnchor],
      );
    }
    const [left, top, right, bottom] = boundsRelativeToAnchors(
      boundsOf(scene.draw.map(({ id }) => scene.records.get(id))),
      [this.faceAnchor],
    );
    if (!this.boardBounds) return [left, top, right, bottom];
    const [boardLeft, boardTop, boardRight, boardBottom] = this.boardBounds;
    return [
      Math.min(boardLeft, left),
      Math.min(boardTop, top),
      Math.max(boardRight, right),
      Math.max(boardBottom, bottom),
    ];
  }
  schedule() {
    if (!this.frame)
      this.frame = requestAnimationFrame(() => {
        this.frame = 0;
        this.render();
      });
  }
  render() {
    if (!this.scene || this.lost) return;
    const c = this.canvas,
      rect = c.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    const ratio = Math.min(devicePixelRatio || 1, 2),
      w = Math.round(rect.width * ratio),
      h = Math.round(rect.height * ratio);
    if (c.width !== w) c.width = w;
    if (c.height !== h) c.height = h;
    this.camera = stageCamera(this.view, w / h, this.faceAnchor, this.library.manifest.focus.height, this.fullBounds);
    let evalPose;
    for (const [id, r] of this.scene.records) {
      const key = r.params.map((p) => this.values[p]).join('|');
      if (this.geometry.get(id)?.key === key) continue;
      let xy;
      if (r.params.every((p) => this.values[p] === this.defaults[p])) xy = new Float32Array(r.neutral);
      else {
        evalPose ??= this.library.evaluator(
          this.scene.graph,
          this.library.core.model,
          this.library.core.frame,
          this.values,
        );
        xy = evalPose(r.nodeId ?? id);
      }
      this.geometry.set(id, { xy, key, box: bounds(xy) });
    }
    const drag = { slot: this.drag.slot, x: (this.drag.x * this.camera.w) / rect.width };
    this.painter.draw(this.scene, this.geometry, this.camera, w, h, drag);
    this.onRender?.();
  }
  slotBounds(slot, viewport) {
    if (!this.scene || !this.camera || this.lost) return null;
    let left = Infinity,
      top = Infinity,
      right = -Infinity,
      bottom = -Infinity;
    for (const draw of this.scene.draw) {
      if (draw.slot !== slot || !this.scene.records.get(draw.id).opacity) continue;
      const box = this.geometry.get(draw.id)?.box;
      if (!box) continue;
      left = Math.min(left, box[0]);
      top = Math.min(top, box[1]);
      right = Math.max(right, box[2]);
      bottom = Math.max(bottom, box[3]);
    }
    if (right <= left || bottom <= top) return null;
    const { x, y, w, h } = this.camera,
      scaleX = viewport.width / w,
      scaleY = viewport.height / h,
      offset = this.drag.slot === slot ? this.drag.x : 0;
    return {
      left: (left - x) * scaleX + offset,
      top: (top - y) * scaleY,
      right: (right - x) * scaleX + offset,
      bottom: (bottom - y) * scaleY,
    };
  }
  hit(clientX, clientY) {
    if (!this.scene || !this.camera || this.lost) return null;
    const box = this.canvas.getBoundingClientRect();
    if (clientX < box.left || clientX >= box.right || clientY < box.top || clientY >= box.bottom)
      return null;
    const x = this.camera.x + ((clientX - box.left) / box.width) * this.camera.w,
      y = this.camera.y + ((clientY - box.top) / box.height) * this.camera.h;
    const alpha = (id) => {
      const r = this.scene.records.get(id),
        geometry = this.geometry.get(id);
      return r && geometry ? alphaAt(r, geometry, this.scene.textures.get(r.atlas), x, y) : 0;
    };
    for (let i = this.scene.draw.length - 1; i >= 0; i--) {
      const { id, slot } = this.scene.draw[i],
        r = this.scene.records.get(id),
        visible = alpha(id);
      if (visible <= 0.16 || (r.masks.length && !r.masks.some((m) => alpha(m) > 0.12))) continue;
      const uncovered = (r.eraseMasks || []).reduce((coverage, mask) => coverage * (1 - alpha(mask)), 1);
      if (visible * uncovered > 0.16) return slot;
    }
    return null;
  }
}
