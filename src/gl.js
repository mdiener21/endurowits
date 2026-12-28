// Thin WebGL2 layer: programs with cached uniforms, textures, framebuffers and vertex arrays.
export function createGL(canvas) {
  const gl = canvas.getContext('webgl2', { antialias: false, alpha: false, depth: false, powerPreference: 'high-performance', preserveDrawingBuffer: false });
  if (!gl) return null;
  gl.hdr = !!(gl.getExtension('EXT_color_buffer_float') || gl.getExtension('EXT_color_buffer_half_float'));
  gl.getExtension('OES_texture_float_linear');
  return gl;
}
export class Program {
  constructor(gl, name, vs, fs) {
    this.gl = gl; const p = this.p = gl.createProgram();
    const sh = (type, src) => {
      const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s); gl.attachShader(p, s); return s;
    };
    const a = sh(gl.VERTEX_SHADER, vs), b = sh(gl.FRAGMENT_SHADER, fs);
    ['aPos', 'aNor', 'aCol', 'aMat', 'iA', 'iB'].forEach((n, i) => gl.bindAttribLocation(p, i, n));
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(`Shader ${name}: ${gl.getShaderInfoLog(a) || ''}${gl.getShaderInfoLog(b) || ''}${gl.getProgramInfoLog(p) || ''}`);
    this.u = {}; let unit = 0;
    for (let i = 0, n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS); i < n; i++) {
      const f = gl.getActiveUniform(p, i), key = f.name.replace('[0]', ''), tex = [gl.SAMPLER_2D, gl.SAMPLER_3D, gl.SAMPLER_2D_SHADOW].includes(f.type);
      this.u[key] = { l: gl.getUniformLocation(p, f.name), t: f.type, unit: tex ? unit++ : -1 };
    }
  }
  use(...sets) {
    this.gl.useProgram(this.p); for (const s of sets) for (const k in s) if (this.u[k]) this.set(k, s[k]); return this;
  }
  set(k, v) {
    const u = this.u[k], gl = this.gl; if (!u) return;
    if (u.unit >= 0) { gl.uniform1i(u.l, u.unit); gl.activeTexture(gl.TEXTURE0 + u.unit); gl.bindTexture(v.target, v.t); return; }
    switch (u.t) {
      case gl.FLOAT: gl.uniform1f(u.l, v); break;
      case gl.INT: gl.uniform1i(u.l, v); break;
      case gl.FLOAT_VEC2: gl.uniform2fv(u.l, v); break;
      case gl.FLOAT_VEC3: gl.uniform3fv(u.l, v); break;
      case gl.FLOAT_VEC4: gl.uniform4fv(u.l, v); break;
      case gl.FLOAT_MAT4: gl.uniformMatrix4fv(u.l, false, v); break;
    }
  }
}
export function texture(gl, o) {
  const target = o.d ? gl.TEXTURE_3D : gl.TEXTURE_2D, t = gl.createTexture(), type = o.type ?? gl.UNSIGNED_BYTE, format = o.format ?? gl.RGBA;
  gl.bindTexture(target, t); gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
  if (o.d) gl.texImage3D(target, 0, o.internal, o.w, o.h, o.d, 0, format, type, o.data ?? null);
  else gl.texImage2D(target, 0, o.internal ?? gl.RGBA8, o.w, o.h, 0, format, type, o.data ?? null);
  const f = o.filter ?? gl.LINEAR, w = o.wrap ?? gl.CLAMP_TO_EDGE;
  gl.texParameteri(target, gl.TEXTURE_MIN_FILTER, o.mip ? gl.LINEAR_MIPMAP_LINEAR : f); gl.texParameteri(target, gl.TEXTURE_MAG_FILTER, f);
  gl.texParameteri(target, gl.TEXTURE_WRAP_S, w); gl.texParameteri(target, gl.TEXTURE_WRAP_T, o.wrapT ?? w); if (o.d) gl.texParameteri(target, gl.TEXTURE_WRAP_R, w);
  if (o.compare) { gl.texParameteri(target, gl.TEXTURE_COMPARE_MODE, gl.COMPARE_REF_TO_TEXTURE); gl.texParameteri(target, gl.TEXTURE_COMPARE_FUNC, gl.LEQUAL); }
  if (o.mip && o.data) gl.generateMipmap(target);
  if (o.aniso) { const e = gl.getExtension('EXT_texture_filter_anisotropic'); if (e) gl.texParameterf(target, e.TEXTURE_MAX_ANISOTROPY_EXT, o.aniso); }
  return { t, target, w: o.w, h: o.h };
}
export function target(gl, w, h, { color = true, depth = null, hdr = true, ...rest } = {}) {
  const f = gl.createFramebuffer(); gl.bindFramebuffer(gl.FRAMEBUFFER, f); let tex = null;
  if (color) {
    const half = hdr && gl.hdr;
    tex = texture(gl, { w, h, internal: half ? gl.RGBA16F : gl.RGBA8, type: half ? gl.HALF_FLOAT : gl.UNSIGNED_BYTE, ...rest });
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex.t, 0);
  }
  if (depth) gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, depth.t, 0);
  return { f, tex, depth, w, h, free() { gl.deleteFramebuffer(f); if (tex) gl.deleteTexture(tex.t); if (depth) gl.deleteTexture(depth.t); } };
}
export const depthTexture = (gl, w, h, compare = false) => texture(gl, { w, h, internal: gl.DEPTH_COMPONENT24, format: gl.DEPTH_COMPONENT, type: gl.UNSIGNED_INT, filter: compare ? gl.LINEAR : gl.NEAREST, compare });

// attrs: [{ loc, size, data | buffer, stride, offset, div }]
export function vao(gl, attrs, index) {
  const v = gl.createVertexArray(); gl.bindVertexArray(v);
  for (const a of attrs) {
    let b = a.buffer; if (!b) { b = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, b); gl.bufferData(gl.ARRAY_BUFFER, a.data, gl.STATIC_DRAW); } else gl.bindBuffer(gl.ARRAY_BUFFER, b);
    gl.enableVertexAttribArray(a.loc); gl.vertexAttribPointer(a.loc, a.size, gl.FLOAT, false, a.stride || 0, a.offset || 0); if (a.div) gl.vertexAttribDivisor(a.loc, a.div);
  }
  let n = 0, type = gl.UNSIGNED_INT;
  if (index) { const b = gl.createBuffer(); gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, b); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, index, gl.STATIC_DRAW); n = index.length; }
  gl.bindVertexArray(null); return { v, n, type };
}
