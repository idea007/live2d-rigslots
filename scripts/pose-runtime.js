// These imports are resolved against the source editor only when building a pack.
import { createRigEvaluationCache, evaluateRigNodeRotation } from '@source/rig';

export function poseEvaluator(nodes, model, frameId, values) {
  const context = { nodes, model, runtimeModelBoardId: frameId, runtimeModelValues: values };
  const rig = createRigEvaluationCache(context);
  const matrices = new Map();
  function world(node) {
    if (matrices.has(node.id)) return matrices.get(node.id);
    const parent = nodes[node.parentId];
    const [a, b, c, d, e, f] = parent ? world(parent) : [1, 0, 0, 1, 0, 0];
    const angle = (evaluateRigNodeRotation(context, node) * Math.PI) / 180;
    const cos = Math.cos(angle),
      sin = Math.sin(angle);
    const px = node.type === 'rotationDeformer' ? node.pivotX : 0;
    const py = node.type === 'rotationDeformer' ? node.pivotY : 0;
    const tx = node.x + px - px * cos + py * sin,
      ty = node.y + py - px * sin - py * cos;
    const result = [
      a * cos + c * sin,
      b * cos + d * sin,
      c * cos - a * sin,
      d * cos - b * sin,
      a * tx + c * ty + e,
      b * tx + d * ty + f,
    ];
    matrices.set(node.id, result);
    return result;
  }
  return (id) => {
    const points = rig.evaluateImageMeshAuthoringNodes(id);
    const warp = rig.createAncestorWarpTransformer(id);
    const [a, b, c, d, e, f] = world(nodes[id]);
    const xy = new Float32Array(points.length * 2);
    points.forEach((point, i) => {
      const { x, y } = warp(point);
      xy[i * 2] = a * x + c * y + e;
      xy[i * 2 + 1] = b * x + d * y + f;
    });
    return xy;
  };
}
