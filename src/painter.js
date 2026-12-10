function shader(gl, type, source) {
  const handle = gl.createShader(type);
  gl.shaderSource(handle, source);
  gl.compileShader(handle);
  if (!gl.getShaderParameter(handle, gl.COMPILE_STATUS)) throw Error(gl.getShaderInfoLog(handle));
  return handle;
}
const vertex =
  'attribute vec2 aPosition; attribute vec2 aUV; uniform vec4 uView; varying vec2 vUV; void main(){vec2 p=(aPosition-uView.xy)*uView.zw;gl_Position=vec4(p.x-1.0,1.0-p.y,0.0,1.0);vUV=aUV;}';
const fragment =
  'precision mediump float; varying vec2 vUV; uniform sampler2D uImage; uniform sampler2D uMask; uniform vec2 uSize; uniform float uOpacity; uniform bool uClipped; void main(){vec4 c=texture2D(uImage,vUV)*uOpacity;if(uClipped)c*=texture2D(uMask,gl_FragCoord.xy/uSize).a;gl_FragColor=c;}';
const maskKey = (masks, eraseMasks) => (masks.length || eraseMasks.length ? JSON.stringify([masks, eraseMasks]) : '');

class GLPainter {
  constructor(gl) {
    this.gl = gl;
    this.textureCache = new Map();
    this.meshes = new Map();
    this.maskW = 0;
    this.maskH = 0;
    const vs = shader(gl, gl.VERTEX_SHADER, vertex),
      fs = shader(gl, gl.FRAGMENT_SHADER, fragment),
      program = gl.createProgram();
    gl.attachShader(program, vs);
    gl.attachShader(program, fs);
    gl.linkProgram(program);
    gl.deleteShader(vs);
    gl.deleteShader(fs);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw Error(gl.getProgramInfoLog(program));
    gl.useProgram(program);
    this.program = program;
    const uniform = (key) => gl.getUniformLocation(program, key);
    this.view = uniform('uView');
    this.size = uniform('uSize');
    this.opacity = uniform('uOpacity');
    this.clipped = uniform('uClipped');
    this.position = gl.getAttribLocation(program, 'aPosition');
    this.uv = gl.getAttribLocation(program, 'aUV');
    gl.enableVertexAttribArray(this.position);
    gl.enableVertexAttribArray(this.uv);
    gl.uniform1i(uniform('uImage'), 0);
    gl.uniform1i(uniform('uMask'), 1);
    gl.enable(gl.BLEND);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
    this.fbo = gl.createFramebuffer();
    this.white = gl.createTexture();
    gl.activeTexture(gl.TEXTURE1);
    this.configure(this.white);
    gl.texImage2D(
      gl.TEXTURE_2D,
      0,
      gl.RGBA,
      1,
      1,
      0,
      gl.RGBA,
      gl.UNSIGNED_BYTE,
      new Uint8Array([255, 255, 255, 255]),
    );
  }
  configure(tex) {
    const g = this.gl;
    g.bindTexture(g.TEXTURE_2D, tex);
    for (const p of [g.TEXTURE_MIN_FILTER, g.TEXTURE_MAG_FILTER]) g.texParameteri(g.TEXTURE_2D, p, g.LINEAR);
    for (const p of [g.TEXTURE_WRAP_S, g.TEXTURE_WRAP_T]) g.texParameteri(g.TEXTURE_2D, p, g.CLAMP_TO_EDGE);
  }
  install(scene) {
    const g = this.gl;
    for (const [file, texture] of this.textureCache)
      if (!scene.textures.has(file)) {
        g.deleteTexture(texture);
        this.textureCache.delete(file);
      }
    for (const [file, t] of scene.textures)
      if (!this.textureCache.has(file)) {
        const texture = g.createTexture();
        g.activeTexture(g.TEXTURE0);
        this.configure(texture);
        g.texImage2D(g.TEXTURE_2D, 0, g.RGBA, g.RGBA, g.UNSIGNED_BYTE, t.image);
        this.textureCache.set(file, texture);
      }
    for (const [id, mesh] of this.meshes)
      if (scene.records.get(id) !== mesh.source) {
        g.deleteBuffer(mesh.pos);
        g.deleteBuffer(mesh.uv);
        g.deleteBuffer(mesh.index);
        this.meshes.delete(id);
      }
    for (const [id, r] of scene.records)
      if (!this.meshes.has(id)) {
        const gpu = {
          source: r,
          pos: g.createBuffer(),
          uv: g.createBuffer(),
          index: g.createBuffer(),
          points: null,
        };
        g.bindBuffer(g.ARRAY_BUFFER, gpu.uv);
        g.bufferData(g.ARRAY_BUFFER, new Float32Array(r.uv), g.STATIC_DRAW);
        g.bindBuffer(g.ELEMENT_ARRAY_BUFFER, gpu.index);
        g.bufferData(g.ELEMENT_ARRAY_BUFFER, new Uint16Array(r.tris), g.STATIC_DRAW);
        this.meshes.set(id, gpu);
      }
  }
  resize(w, h) {
    const g = this.gl;
    if (this.maskW === w && this.maskH === h) return;
    if (this.mask) g.deleteTexture(this.mask);
    this.maskW = w;
    this.maskH = h;
    this.mask = g.createTexture();
    g.activeTexture(g.TEXTURE1);
    this.configure(this.mask);
    g.texImage2D(g.TEXTURE_2D, 0, g.RGBA, w, h, 0, g.RGBA, g.UNSIGNED_BYTE, null);
    g.bindFramebuffer(g.FRAMEBUFFER, this.fbo);
    g.framebufferTexture2D(g.FRAMEBUFFER, g.COLOR_ATTACHMENT0, g.TEXTURE_2D, this.mask, 0);
    g.bindFramebuffer(g.FRAMEBUFFER, null);
  }
  draw(scene, geometry, camera, w, h, drag) {
    const g = this.gl;
    this.resize(w, h);
    g.viewport(0, 0, w, h);
    g.uniform2f(this.size, w, h);
    g.bindFramebuffer(g.FRAMEBUFFER, null);
    g.clearColor(0, 0, 0, 0);
    g.clear(g.COLOR_BUFFER_BIT);
    let lastMask = '',
      lastMaskOffset = 0,
      viewOffset;
    const render = (id, mode) => {
      const r = scene.records.get(id),
        m = this.meshes.get(id);
      if (!r || !m) return;
      const pos = geometry.get(id).xy;
      g.bindBuffer(g.ARRAY_BUFFER, m.pos);
      if (m.points !== pos) {
        g.bufferData(g.ARRAY_BUFFER, pos, g.DYNAMIC_DRAW);
        m.points = pos;
      }
      g.vertexAttribPointer(this.position, 2, g.FLOAT, false, 0, 0);
      g.bindBuffer(g.ARRAY_BUFFER, m.uv);
      g.vertexAttribPointer(this.uv, 2, g.FLOAT, false, 0, 0);
      g.bindBuffer(g.ELEMENT_ARRAY_BUFFER, m.index);
      g.activeTexture(g.TEXTURE0);
      g.bindTexture(g.TEXTURE_2D, this.textureCache.get(r.atlas));
      g.activeTexture(g.TEXTURE1);
      const clip = mode === 'clipped',
        erase = mode === 'erase',
        multiply = (mode === 'draw' || clip) && r.blend === 'multiply';
      g.bindTexture(g.TEXTURE_2D, clip ? this.mask : this.white);
      g.blendFuncSeparate(
        erase ? g.ZERO : multiply ? g.DST_COLOR : g.ONE,
        g.ONE_MINUS_SRC_ALPHA,
        erase ? g.ZERO : g.ONE,
        g.ONE_MINUS_SRC_ALPHA,
      );
      g.uniform1i(this.clipped, clip ? 1 : 0);
      g.uniform1f(this.opacity, r.opacity);
      g.drawElements(g.TRIANGLES, r.tris.length, g.UNSIGNED_SHORT, 0);
    };
    for (const { id, slot } of scene.draw) {
      const { masks, eraseMasks = [] } = scene.records.get(id),
        offset = slot === drag.slot ? drag.x : 0,
        key = maskKey(masks, eraseMasks);
      if (offset !== viewOffset) {
        g.uniform4f(this.view, camera.x - offset, camera.y, 2 / camera.w, 2 / camera.h);
        viewOffset = offset;
      }
      // A dragged part and its clipping masks move together.
      if (key && (key !== lastMask || offset !== lastMaskOffset)) {
        g.activeTexture(g.TEXTURE1);
        g.bindTexture(g.TEXTURE_2D, this.white);
        g.bindFramebuffer(g.FRAMEBUFFER, this.fbo);
        g.clearColor(0, 0, 0, masks.length ? 0 : 1);
        g.clear(g.COLOR_BUFFER_BIT);
        for (const mid of masks) render(mid, 'mask');
        for (const mid of eraseMasks) render(mid, 'erase');
        g.bindFramebuffer(g.FRAMEBUFFER, null);
        lastMask = key;
        lastMaskOffset = offset;
      }
      render(id, key ? 'clipped' : 'draw');
    }
  }
}

// Canvas fallback draws the same textured triangles and alpha masks.
class SoftwarePainter {
  constructor(g) {
    this.g = g;
  }
  install() {}
  draw(scene, geometry, camera, w, h, drag) {
    const g = this.g,
      s = w / camera.w;
    function paint(ctx, id, offset) {
      const r = scene.records.get(id);
      if (!r) return;
      const source = scene.textures.get(r.atlas).image,
        xy = geometry.get(id).xy;
      for (let k = 0; k < r.tris.length; k += 3) {
        const v = r.tris
          .slice(k, k + 3)
          .map((i) => ({
            x: (xy[i * 2] - camera.x + offset) * s,
            y: (xy[i * 2 + 1] - camera.y) * s,
            u: r.uv[i * 2] * source.width,
            v: r.uv[i * 2 + 1] * source.height,
          }));
        const [a, b, c] = v,
          du = b.u - a.u,
          dv = b.v - a.v,
          eu = c.u - a.u,
          ev = c.v - a.v,
          det = du * ev - eu * dv;
        if (Math.abs(det) < 1e-6) continue;
        const ax = ((b.x - a.x) * ev - (c.x - a.x) * dv) / det,
          ay = ((b.y - a.y) * ev - (c.y - a.y) * dv) / det;
        const bx = (du * (c.x - a.x) - eu * (b.x - a.x)) / det,
          by = (du * (c.y - a.y) - eu * (b.y - a.y)) / det;
        ctx.save();
        ctx.globalAlpha = r.opacity;
        ctx.beginPath();
        ctx.moveTo(a.x, a.y);
        ctx.lineTo(b.x, b.y);
        ctx.lineTo(c.x, c.y);
        ctx.closePath();
        ctx.clip();
        ctx.transform(ax, ay, bx, by, a.x - ax * a.u - bx * a.v, a.y - ay * a.u - by * a.v);
        ctx.drawImage(source, 0, 0);
        ctx.restore();
      }
    }
    g.clearRect(0, 0, w, h);
    let lastMask = '',
      lastMaskOffset = 0;
    for (const { id, slot } of scene.draw) {
      const { blend, masks, eraseMasks = [] } = scene.records.get(id),
        offset = slot === drag.slot ? drag.x : 0,
        key = maskKey(masks, eraseMasks);
      g.globalCompositeOperation = blend === 'multiply' ? 'multiply' : 'source-over';
      if (!key) {
        paint(g, id, offset);
        continue;
      }
      if (!this.layer || this.layer.width !== w || this.layer.height !== h) {
        this.layer = document.createElement('canvas');
        this.mask = document.createElement('canvas');
        for (const c of [this.layer, this.mask]) {
          c.width = w;
          c.height = h;
        }
      }
      const dst = this.layer.getContext('2d'),
        mask = this.mask.getContext('2d');
      dst.clearRect(0, 0, w, h);
      paint(dst, id, offset);
      if (key !== lastMask || offset !== lastMaskOffset) {
        mask.clearRect(0, 0, w, h);
        if (masks.length) {
          for (const m of masks) paint(mask, m, offset);
        } else mask.fillRect(0, 0, w, h);
        mask.globalCompositeOperation = 'destination-out';
        for (const m of eraseMasks) paint(mask, m, offset);
        mask.globalCompositeOperation = 'source-over';
        lastMask = key;
        lastMaskOffset = offset;
      }
      dst.globalCompositeOperation = 'destination-in';
      dst.drawImage(this.mask, 0, 0);
      dst.globalCompositeOperation = 'source-over';
      g.drawImage(this.layer, 0, 0);
    }
    g.globalCompositeOperation = 'source-over';
  }
}
export function createPainter(canvas) {
  const gl = canvas.getContext('webgl', {
    alpha: true,
    antialias: true,
    premultipliedAlpha: true,
    depth: false,
    stencil: false,
  });
  return gl ? new GLPainter(gl) : new SoftwarePainter(canvas.getContext('2d'));
}
