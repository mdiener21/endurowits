// All GLSL. `common` holds the light model shared by every surface: one physically based BRDF,
// one sky, one haze, so rock, snow, water and metal agree with each other.
const head = `#version 300 es
precision highp float; precision highp int; precision highp sampler2D; precision highp sampler3D; precision highp sampler2DShadow;
const float PI = 3.14159265;
`;
const mapping = `
uniform sampler2D uHeight, uMap, uSplat;
const float SIZE = 1536., CELL = 1.5; const int N = 1024;
vec2 fold(vec2 p){ vec2 u = mod(p + 768., 3072.); return mix(u, 3072. - u, step(1536., u)); }   // mirrored beyond the border
vec2 foldSign(vec2 p){ return 1. - 2. * step(1536., mod(p + 768., 3072.)); }
vec2 wuv(vec2 p){ return (fold(p) / CELL + .5) / float(N); }
float height(vec2 p){
  vec2 f = min(fold(p) / CELL, float(N) - 1.001); ivec2 i = ivec2(f); f -= vec2(i);
  float a = texelFetch(uHeight, i, 0).r, b = texelFetch(uHeight, i + ivec2(1,0), 0).r, c = texelFetch(uHeight, i + ivec2(0,1), 0).r, d = texelFetch(uHeight, i + ivec2(1,1), 0).r;
  return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
}
float height0(vec2 p){ return texelFetch(uHeight, ivec2(min(fold(p) / CELL, float(N) - 1.)), 0).r; }
`;
const skyFn = `
uniform sampler2D uSky;
vec3 sky(vec3 d, float lod){ return textureLod(uSky, vec2(atan(d.x, d.z) / (2. * PI) + .5, .5 + .5 * sign(d.y) * sqrt(abs(d.y))), lod).rgb; }
`;
const common = skyFn + `
uniform vec3 uCam, uSun, uSunCol; uniform float uTime, uHaze;
uniform sampler2D uNoise; uniform sampler2DShadow uShadow; uniform mat4 uShadowVP;
vec3 haze(vec3 c, vec3 p){
  vec3 d = p - uCam; float l = length(d); d /= max(l, 1e-3); const float H = 95.;
  float k = d.y / H, a = uHaze * exp(-max(uCam.y, 0.) / H) * (abs(k * l) > 1e-3 ? (1. - exp(-l * k)) / k : l);
  vec3 ext = exp(-a * vec3(.78, 1., 1.3));
  return c * ext + sky(normalize(vec3(d.x, max(d.y, 0.) + .05, d.z)), 2.) * (1. - ext);
}
float nearShadow(vec3 p){
  vec4 q = uShadowVP * vec4(p, 1.); vec3 s = q.xyz * .5 + .5; vec2 e = abs(q.xy); float edge = smoothstep(.8, .98, max(e.x, e.y));
  if (edge >= 1.) return 1.;
  float t = 1. / float(textureSize(uShadow, 0).x), r = 0.; s.z -= .0012;
  r += texture(uShadow, s + vec3(-.6, -.9, 0.) * t); r += texture(uShadow, s + vec3(.9, -.6, 0.) * t); r += texture(uShadow, s + vec3(.6, .9, 0.) * t); r += texture(uShadow, s + vec3(-.9, .6, 0.) * t);
  return mix(r * .25, 1., edge);
}
// Cook-Torrance with GGX, plus sky light for diffuse and reflections
vec3 shade(vec3 p, vec3 n, vec3 alb, float rough, float metal, float sh, float ao){
  vec3 v = normalize(uCam - p), h = normalize(v + uSun); rough = clamp(rough, .06, 1.);
  float nl = max(dot(n, uSun), 0.), nv = max(dot(n, v), 1e-3), nh = max(dot(n, h), 0.), vh = max(dot(v, h), 0.), a = rough * rough, a2 = a * a;
  vec3 f0 = mix(vec3(.04), alb, metal), F = f0 + (1. - f0) * pow(1. - vh, 5.);
  float d = nh * nh * (a2 - 1.) + 1., D = a2 / (PI * d * d), V = .5 / (nl * sqrt(nv * nv * (1. - a2) + a2) + nv * sqrt(nl * nl * (1. - a2) + a2) + 1e-4);
  vec3 dif = alb * (1. - metal), c = (dif * (1. - F) / PI + min(D * V, 40.) * F) * nl * sh * uSunCol;
  vec4 r = rough * vec4(-1., -.0275, -.572, .022) + vec4(1., .0425, 1.04, -.04); float a4 = min(r.x * r.x, exp2(-9.28 * nv)) * r.x + r.y; vec2 ab = vec2(-1.04, 1.04) * a4 + r.zw;
  vec3 refl = reflect(-v, n); refl.y = abs(refl.y) * .98 + .02;
  c += dif * (sky(normalize(vec3(n.x, n.y * .5 + .62, n.z)), 5.) * (.95 + .45 * n.y) + uSunCol * vec3(.022, .02, .014) * (1.2 - n.y)) * ao;
  return c + sky(refl, rough * 5.5) * (f0 * ab.x + ab.y) * ao * mix(.5, 1., sh);
}
vec4 rockMat(vec3 p, vec3 n, out vec3 nn){   // pale limestone in tilted layers: rgb + roughness
  vec3 w = pow(abs(n), vec3(4.)); w /= w.x + w.y + w.z;
  vec4 a = texture(uNoise, p.zy * .11) * w.x + texture(uNoise, p.xz * .11) * w.y + texture(uNoise, p.xy * .11) * w.z;
  vec4 b = texture(uNoise, p.zy * .53) * w.x + texture(uNoise, p.xz * .53) * w.y + texture(uNoise, p.xy * .53) * w.z;
  float big = texture(uNoise, p.xz * .006).r, band = texture(uNoise, vec2(p.y * .045 + p.x * .008 + a.r * .06, big * .3)).r;
  float crack = smoothstep(.0, .22, a.g) * smoothstep(-.1, .2, b.g);
  vec3 c = mix(vec3(.30, .275, .245), vec3(.56, .54, .50), a.r * .6 + band * .6); c = mix(c, vec3(.42, .33, .24), smoothstep(.55, .8, big) * .4); c *= .45 + .55 * crack;
  vec2 d = (a.ba - .5) * 1.5 + (b.ba - .5) * 1.1; nn = normalize(n + vec3(d.x, 0., d.y) * (1. - w.y * .3) + vec3(0., d.x * .6, 0.) * (1. - w.y));
  return vec4(c, .62 + .3 * b.r);
}
`;
export const quadVS = head + `out vec2 vUV; void main(){ vec2 p = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2); vUV = p; gl_Position = vec4(p * 2. - 1., 1., 1.); }`;

// ---- baked maps ----
// Single scattering through a Rayleigh and Mie atmosphere, stored as a small panorama
export const atmosphere = `
const vec3 bR = vec3(5.8e-6, 13.5e-6, 33.1e-6), bO = vec3(.65e-6, 1.88e-6, .085e-6);
`;
export const skyFS = head + atmosphere + `in vec2 vUV; out vec4 o; uniform vec3 uSun; uniform float uMie;
float hit(vec3 p, vec3 d, float R){ float b = dot(p, d), c = dot(p, p) - R * R, h = b * b - c; return h < 0. ? -1. : -b + sqrt(h); }
void main(){
  float phi = (vUV.x - .5) * 2. * PI, s = vUV.y * 2. - 1., y = s * abs(s), yy = max(y, .003); float r = sqrt(max(0., 1. - yy * yy)); vec3 d = vec3(sin(phi) * r, yy, cos(phi) * r);
  const float R = 6371e3, T = 6451e3; vec3 p = vec3(0., R + 400., 0.); float L = hit(p, d, T), ds = L / 24.; vec3 odv = vec3(0.), sR = vec3(0.), sM = vec3(0.);
  for (int i = 0; i < 24; i++){
    float f0 = float(i) / 24., f1 = float(i + 1) / 24.; float a = f0 * f0 * L, b = f1 * f1 * L, st = b - a; vec3 q = p + d * (a + b) * .5; float h = length(q) - R;
    vec3 den = vec3(exp(-h / 8000.), exp(-h / 1200.), max(0., 1. - abs(h - 25000.) / 15000.)) * st; odv += den;
    float l2 = hit(q, uSun, T), s2 = l2 / 8.; vec3 od = vec3(0.);
    for (int j = 0; j < 8; j++){ float hh = length(q + uSun * (float(j) + .5) * s2) - R; od += vec3(exp(-hh / 8000.), exp(-hh / 1200.), max(0., 1. - abs(hh - 25000.) / 15000.)) * s2; }
    vec3 tau = bR * (odv.x + od.x) + uMie * 1.1 * (odv.y + od.y) + bO * (odv.z + od.z), att = exp(-tau); sR += att * den.x; sM += att * den.y;
  }
  float mu = dot(d, uSun), g = .78, pR = 3. / (16. * PI) * (1. + mu * mu), pM = 3. / (8. * PI) * ((1. - g * g) * (1. + mu * mu)) / ((2. + g * g) * pow(1. + g * g - 2. * g * mu, 1.5));
  vec3 c = 20. * (sR * bR * (pR + .055) + sM * uMie * (pM + .02));   // the constants stand in for multiple scattering
  if (y < 0.) c *= mix(1., .3, smoothstep(0., -.35, y));
  o = vec4(c, 1.);
}`;
// Normal, sun shadow and ambient occlusion of the whole terrain
export const mapFS = head + mapping + `in vec2 vUV; out vec4 o; uniform vec3 uSun;
void main(){
  vec2 p = vUV * SIZE - 768. - .75; float h = height(p), e = 1.5;
  vec2 g = vec2(height(p - vec2(e, 0.)) - height(p + vec2(e, 0.)), height(p - vec2(0., e)) - height(p + vec2(0., e))) / (2. * e);
  vec3 n = normalize(vec3(g.x, 1., g.y)); float s = 1., t = 2.5; vec3 q = vec3(p.x, max(h, 0.) + .3, p.y);
  for (int i = 0; i < 72; i++){ vec3 r = q + uSun * t; if (r.y > 430.) break; s = min(s, .5 + 22. * (r.y - height0(r.xz)) / t); if (s < 0.) break; t += 1.6 + t * .055; }
  float ao = 0.;
  for (int i = 0; i < 8; i++){ float a = float(i) * .7854 + .2; vec2 d = vec2(cos(a), sin(a)); float m = 0.; for (int j = 1; j < 6; j++){ float l = 3. * float(j * j); m = max(m, (height0(p + d * l) - h) / l); } ao += 1. / sqrt(1. + m * m * 1.4) ; }
  o = vec4(n.xz * .5 + .5, clamp(s, 0., 1.), ao / 8.);
}`;

// ---- terrain ----
const terrainMat = `
void ground(vec3 p, out vec3 alb, out vec3 n, out float rough, out float sh, out float ao){
  vec2 uv = wuv(p.xz); vec4 m = texture(uMap, uv), sp = texture(uSplat, uv); vec2 nx = (m.xy * 2. - 1.) * foldSign(p.xz);
  n = normalize(vec3(nx.x, sqrt(max(.02, 1. - dot(nx, nx))), nx.y)); sh = m.z; ao = m.w;
  float dist = length(p - uCam), fine = exp(-dist * .022), mid = exp(-dist * .004);
  vec4 a = texture(uNoise, p.xz * .047), b = texture(uNoise, p.xz * .31), c = texture(uNoise, p.xz * 1.7), big = texture(uNoise, p.xz * .0043);
  // meadow and forest floor
  vec3 grass = mix(vec3(.085, .125, .028), vec3(.19, .205, .055), a.r * .75 + big.r * .4 - .15); grass = mix(grass, vec3(.24, .20, .085), smoothstep(.5, .85, big.g + a.r * .25) * .55);
  grass *= .62 + .6 * mix(.6, b.r, .35 + .65 * fine); vec3 floorC = mix(vec3(.055, .05, .026), vec3(.10, .075, .04), b.r);
  float wood = smoothstep(.25, .85, sp.a); alb = mix(grass, floorC, wood * mix(.35, .8, mid)); alb = mix(alb, vec3(.034, .056, .022), wood * (1. - mid) * .85); rough = .92;
  vec2 dn = (b.ba - .5) * 1.0 * fine + (c.ba - .5) * .9 * fine + (a.ba - .5) * .7 * mid;
  // rock on steep ground, scree below it
  vec3 rn; vec4 rk = rockMat(p, n, rn); float steep = smoothstep(.75, .60, n.y + (a.r - .5) * .22 + (b.r - .5) * .08), scree = smoothstep(.90, .78, n.y + (a.r - .5) * .2) * (1. - steep);
  alb = mix(alb, mix(vec3(.30, .27, .22), vec3(.45, .42, .37), c.r) * (.5 + .5 * smoothstep(.05, .3, b.g)), scree * .8 * (1. - wood * .5));
  alb = mix(alb, rk.rgb, steep); rough = mix(rough, rk.a, steep);
  // shore pebbles and wet edge
  float shore = smoothstep(1.7, .5, p.y + (a.r - .5) * .9); alb = mix(alb, mix(vec3(.22, .19, .15), vec3(.44, .40, .34), c.r) * (.45 + .55 * smoothstep(0., .25, c.g)), shore);
  float wet = smoothstep(.5, .02, p.y + (b.r - .5) * .15); alb *= mix(1., .45, wet); rough = mix(rough, .25, wet);
  // trails
  float gr = smoothstep(.3, .62, sp.r + (b.r - .5) * .35), di = smoothstep(.3, .6, sp.g + (b.r - .5) * .35), as = smoothstep(.45, .55, sp.b + (c.r - .5) * .12);
  vec3 grav = mix(vec3(.25, .215, .17), vec3(.52, .47, .39), c.r * .8 + a.r * .25) * (.55 + .45 * smoothstep(.0, .22, c.g)); alb = mix(alb, grav, gr); rough = mix(rough, .88, gr);
  vec3 dirt = mix(vec3(.105, .062, .033), vec3(.25, .155, .085), b.r * .7 + a.r * .4) * (.7 + .3 * smoothstep(0., .3, c.g)); float puddle = di * smoothstep(.36, .27, a.r) * smoothstep(.97, .99, n.y);
  alb = mix(alb, dirt, di); rough = mix(rough, .9 - .2 * a.r, di); alb *= 1. - .5 * puddle; rough = mix(rough, .07, puddle * smoothstep(.45, .6, b.r + .2)); dn *= 1. - puddle;
  vec3 asph = vec3(.062, .063, .066) * (.75 + .5 * texture(uNoise, p.xz * 5.3).r) + .018 * a.r; vec2 q = p.xz - vec2(470., 40.);
  float line = step(abs(abs(q.y) - 13.4), .07) * step(abs(q.x), 50.) + step(abs(abs(q.x) - 50.), .07) * step(abs(q.y), 13.4); asph = mix(asph, vec3(.62), min(line, 1.) * (.45 + .5 * b.r));
  alb = mix(alb, asph, as); rough = mix(rough, .78, as); dn *= mix(1., .07, as);
  n = normalize(mix(n + vec3(dn.x, 0., dn.y), rn, steep));
  // snow settles on flat high ground
  float sn = smoothstep(-14., 16., p.y - 158. + (big.r - .5) * 46. + (a.r - .5) * 14.) * smoothstep(.55, .76, n.y + (a.r - .5) * .1); sn *= 1. - di * .55;
  alb = mix(alb, vec3(.84, .88, .94), sn); rough = mix(rough, .55, sn); n = normalize(mix(n, normalize(vec3(nx.x + (a.b - .5) * .25 + (b.b - .5) * .12, 1., nx.y + (a.a - .5) * .25 + (b.a - .5) * .12)), sn * .75));
}`;
export const terrainVS = head + mapping + `layout(location=0) in vec2 aPos; layout(location=4) in vec4 iA; uniform mat4 uVP; uniform vec3 uCam; out vec3 vP;
void main(){   // iA: corner x, z, size, range. Vertices slide onto the coarser grid before a level changes.
  vec2 p = iA.xy + aPos * iA.z; float s = iA.z / 16., h = height(p), d = distance(vec3(p.x, h, p.y), uCam), k = clamp((d / iA.w - .62) / .3, 0., 1.);
  vec2 f = fract(aPos * 8.) * 2.; p -= f * s * k; vP = vec3(p.x, height(p), p.y); gl_Position = uVP * vec4(vP, 1.);
}`;
export const terrainFS = head + mapping + common + terrainMat + `in vec3 vP; out vec4 o;
void main(){ vec3 a, n; float r, s, ao; ground(vP, a, n, r, s, ao); vec3 c = shade(vP, n, a, r, 0., s * nearShadow(vP), ao);
  if (vP.y < 0.) c *= exp(vP.y * vec3(.9, .35, .3)); o = vec4(haze(c, vP), 0.); }`;
export const farFS = head + mapping + common + terrainMat + `in vec2 vUV; out vec4 o;   // lit colour of the whole map, used in reflections
void main(){ vec2 p = vUV * SIZE - 768.; vec3 P = vec3(p.x, height(p), p.y), a, n; float r, s, ao; ground(P, a, n, r, s, ao); o = vec4(a * (uSunCol * max(dot(n, uSun), 0.) * s / PI + sky(vec3(0., 1., 0.), 5.) * ao), 1.); }`;

// ---- lake ----
const waves = `
vec3 wave(vec2 p, vec4 w, float amp, inout vec3 dx, inout vec3 dz){   // Gerstner: dir.xy, length, steepness
  float k = 2. * PI / w.z, c = sqrt(9.8 / k), f = k * (dot(w.xy, p) - c * uTime), a = amp * w.w / k, s = sin(f), q = cos(f);
  dx += vec3(-w.x * w.x * w.w * amp * s, w.x * w.w * amp * q, -w.x * w.y * w.w * amp * s); dz += vec3(-w.x * w.y * w.w * amp * s, w.y * w.w * amp * q, -w.y * w.y * w.w * amp * s);
  return vec3(w.x * a * q, a * s, w.y * a * q);
}
vec3 sea(vec2 p, float amp, out vec3 n){
  vec3 dx = vec3(1., 0., 0.), dz = vec3(0., 0., 1.), o = vec3(0.);
  o += wave(p, vec4(.95, .31, 13., .11), amp, dx, dz); o += wave(p, vec4(.72, -.69, 7.7, .10), amp, dx, dz); o += wave(p, vec4(.99, -.10, 4.3, .09), amp, dx, dz); o += wave(p, vec4(.5, .866, 2.6, .07), amp, dx, dz);
  n = normalize(cross(dz, dx)); return o;
}`;
export const waterVS = head + mapping + `uniform mat4 uVP; uniform vec3 uCam; uniform float uTime, uWind; layout(location=0) in vec2 aPos; out vec3 vP; out vec2 vQ;` + waves + `
void main(){ vec2 c = floor(uCam.xz / 2.) * 2.; vec2 p = c + aPos; float h = height(p), amp = uWind * smoothstep(0., 3., -h) * smoothstep(420., 120., length(aPos)); vec3 n; vQ = p; vP = vec3(p.x, 0., p.y) + sea(p, amp, n); gl_Position = uVP * vec4(vP, 1.); }`;
export const waterFS = head + mapping + common + waves + `in vec3 vP; in vec2 vQ; out vec4 o; uniform float uWind; uniform sampler2D uFar; uniform int uSteps;
void main(){
  float h = height(vQ), depth = vP.y - h; if (depth < -.05) discard; float dist = length(vP - uCam); vec3 n; sea(vQ, uWind * smoothstep(0., 3., -h) * smoothstep(420., 120., distance(vQ, uCam.xz)), n);
  vec2 d = (texture(uNoise, vQ * .09 + uTime * vec2(.021, .012)).ba + texture(uNoise, vQ * .17 - uTime * vec2(.017, .026)).ba - 1.) * .32 + (texture(uNoise, vQ * .6 + uTime * vec2(.05, .03)).ba - .5) * .3 * exp(-dist * .03);
  n = normalize(n + vec3(d.x, 0., d.y) * (.35 + .5 * uWind) * mix(1., .45, smoothstep(60., 500., dist)));
  vec3 v = normalize(uCam - vP); float nv = max(dot(n, v), .02), F = .02 + .98 * pow(1. - nv, 5.); vec3 r = reflect(-v, n); r.y = abs(r.y) + .01; r = normalize(r);
  vec3 refl = sky(r, 1.2); float t = 4.;                         // march the height field so the real peaks are mirrored
  for (int i = 0; i < uSteps; i++){ vec3 q = vP + r * t; if (q.y > 420.) break; if (q.y < height0(q.xz)){ vec3 a = haze(textureLod(uFar, wuv(q.xz), 1.).rgb, q); refl = a; break; } t *= 1.24; t += 2.; }
  float sh = texture(uMap, wuv(vQ)).z * nearShadow(vP); vec3 hv = normalize(v + uSun); float nh = max(dot(n, hv), 0.), spec = pow(nh, 420.) * 90. + pow(nh, 60.) * .8;
  vec3 ab = exp(-depth * vec3(.62, .16, .13)), body = vec3(.010, .058, .066) * (sky(vec3(0., 1., 0.), 5.) * 2.6 + uSunCol * .14 * sh) * (1. + .8 * max(0., vP.y));
  vec3 c = mix(body * (1. - ab.g * .75), refl, F) + uSunCol * spec * F * sh;
  float ln = texture(uNoise, vQ * .35 + vec2(uTime * .03, 0.)).r, foam = smoothstep(.5, .0, depth + (ln - .5) * .5 + .10 * sin(uTime * 1.3 + vQ.x * .3)) * smoothstep(.42, .62, ln) + smoothstep(.27, .42, vP.y) * smoothstep(.5, .75, ln) * .5;
  c = mix(c, (uSunCol * .22 * sh + sky(vec3(0., 1., 0.), 5.)) * .8, clamp(foam, 0., .85));
  o = vec4(haze(c, vP), clamp(1. - ab.g * (1. - F) * .95 + foam, 0., 1.));
}`;

// ---- trees, grass, stones ----
export const treeVS = head + `layout(location=0) in vec3 aPos; layout(location=1) in vec3 aNor; layout(location=4) in vec4 iA; layout(location=5) in float iB; uniform mat4 uVP; uniform float uTime; out vec3 vP, vN; out vec2 vS;
void main(){ float a = iB * 6.283, c = cos(a), s = sin(a); vec3 q = aPos * iA.w * vec3(1., .85 + .5 * fract(iB * 7.), 1.); q = vec3(c * q.x + s * q.z, q.y, c * q.z - s * q.x); float w = q.y * q.y * .00035; q.x += w * sin(uTime * 1.4 + iA.x * .2) ; q.z += w * cos(uTime * 1.1 + iA.z * .2);
  vP = q + iA.xyz; vN = vec3(c * aNor.x + s * aNor.z, aNor.y, c * aNor.z - s * aNor.x); vS = vec2(iB, length(aPos.xz) / max(.4, 2.6 * (1. - aPos.y / 13.))); gl_Position = uVP * vec4(vP, 1.); }`;
export const treeFS = head + mapping + common + `in vec3 vP, vN; in vec2 vS; out vec4 o;
void main(){ float cd = distance(vP, uCam); if (cd < 5. && fract(52.98 * fract(dot(gl_FragCoord.xy, vec2(.0671, .00584)))) > cd * .4 - 1.) discard; vec3 n = normalize(vN); vec4 t = texture(uNoise, vec2(atan(vN.x, vN.z) * .9 + vS.x, vP.y * .22)); float tip = clamp(vS.y, 0., 1.), l = t.r;
  vec3 c = mix(vec3(.008, .018, .009), vec3(.036, .070, .022), tip * (.25 + 1.1 * l)); c = mix(c, vec3(.10, .105, .03), step(.86, fract(vS.x * 13.)) * .5); if (vN.y > 1.5) { c = vec3(.07, .05, .035); n = normalize(vec3(vN.x, 0., vN.z)); }
  float sn = smoothstep(138., 172., vP.y + l * 18.) * smoothstep(.1, .55, n.y + (l - .5) * .5); c = mix(c, vec3(.82, .87, .93), sn);
  float sh = texture(uMap, wuv(vP.xz)).z; vec3 v = normalize(uCam - vP); vec3 r = shade(vP, normalize(n + (t.xyz - .5) * .9), c, 1., 0., sh * mix(1., nearShadow(vP + n * .25), .75), (.25 + .55 * tip) * (.5 + l)); r += c * uSunCol * sh * .22 * pow(max(dot(-v, uSun), 0.), 3.) * tip; o = vec4(haze(r, vP), 0.); }`;
export const depthTreeVS = head + `layout(location=0) in vec3 aPos; layout(location=4) in vec4 iA; layout(location=5) in float iB; uniform mat4 uVP; void main(){ float a = iB * 6.283, c = cos(a), s = sin(a); vec3 q = aPos * iA.w * vec3(1., .85 + .5 * fract(iB * 7.), 1.); gl_Position = uVP * vec4(vec3(c * q.x + s * q.z, q.y, c * q.z - s * q.x) + iA.xyz, 1.); }`;
export const depthFS = head + `void main(){}`;
export const grassVS = head + mapping + `uniform mat4 uVP; uniform vec3 uCam; uniform float uTime; uniform int uGrid; out vec3 vP; out vec4 vC;
float hash(vec2 p){ p = fract(p * vec2(.1031, .1030)); p += dot(p, p.yx + 33.33); return fract((p.x + p.y) * p.x); }
void main(){
  const float S = .52; ivec2 g = ivec2(gl_InstanceID % uGrid, gl_InstanceID / uGrid) - uGrid / 2; vec2 c = floor(uCam.xz / S) + vec2(g), p = (c + vec2(hash(c), hash(c + 37.))) * S; float h = height(p), rad = float(uGrid) * S * .5;
  vec2 uv = wuv(p); vec4 sp = textureLod(uSplat, uv, 0.), m = textureLod(uMap, uv, 0.); vec2 nx = m.xy * 2. - 1.; float ny = sqrt(max(0., 1. - dot(nx, nx)));
  float k = hash(c + 9.), on = step(.9, h) * step(h, 150.) * step(max(sp.r, max(sp.g, sp.b)), .22) * step(.82, ny) * step(k * .9, 1. - sp.a * .8), fade = smoothstep(rad, rad * .55, distance(p, uCam.xz));
  int b = gl_VertexID / 3, v = gl_VertexID % 3; float a = (float(b) / 5. + k) * 6.283, tall = (.13 + .3 * hash(c + 5.)) * (.6 + .5 * hash(c + float(b))) * on * fade; vec2 d = vec2(cos(a), sin(a)), sd = vec2(-d.y, d.x);
  vec3 q = vec3(p.x, h - .02, p.y) + vec3(d.x, 0., d.y) * .05; float t = v == 2 ? 1. : 0.; q.xz += sd * (v == 0 ? -.016 : v == 1 ? .016 : 0.) * (on * fade); q.xz += d * t * tall * .55 + t * tall * .28 * vec2(sin(uTime * 2.1 + p.x * .6), cos(uTime * 1.7 + p.y * .5)); q.y += t * tall;
  vC = vec4(mix(vec3(.05, .085, .018), mix(vec3(.17, .24, .05), vec3(.30, .27, .11), hash(c + 3.)), t), m.z); if (t > .5 && k > .93) vC.rgb = k > .965 ? vec3(.75, .72, .62) : vec3(.62, .43, .04); vP = q; gl_Position = uVP * vec4(q, 1.);
}`;
export const grassFS = head + common + `in vec3 vP; in vec4 vC; out vec4 o; void main(){ vec3 v = normalize(uCam - vP); float s = vC.a * nearShadow(vP); vec3 c = vC.rgb * (uSunCol * s * (max(uSun.y, .15) / PI + .16 * pow(max(dot(-v, uSun), 0.), 4.)) + sky(vec3(0., 1., 0.), 5.) * .8); o = vec4(haze(c, vP), 0.); }`;
export const stoneVS = head + `layout(location=0) in vec3 aPos; layout(location=1) in vec3 aNor; layout(location=4) in vec4 iA; layout(location=5) in float iB; uniform mat4 uVP; out vec3 vP, vN;
void main(){ float a = iB * 6.283, c = cos(a), s = sin(a); vec3 k = vec3(1., .62 + .4 * fract(iB * 5.), .75 + .5 * fract(iB * 11.)); vec3 q = aPos * iA.w * k, n = aNor / k; vP = vec3(c * q.x + s * q.z, q.y, c * q.z - s * q.x) + iA.xyz; vN = vec3(c * n.x + s * n.z, n.y, c * n.z - s * n.x); gl_Position = uVP * vec4(vP, 1.); }`;
export const stoneFS = head + mapping + common + `in vec3 vP, vN; out vec4 o; void main(){ vec3 n = normalize(vN), rn; vec4 r = rockMat(vP * 1.6, n, rn); float g = texture(uNoise, vP.xz * .3).r; vec3 c = mix(r.rgb, vec3(.10, .12, .035), smoothstep(.45, .7, n.y * .6 + g * .5) * step(vP.y, 140.) * .75);
  float sn = smoothstep(140., 172., vP.y + g * 20.) * smoothstep(.35, .7, n.y); c = mix(c, vec3(.84, .88, .94), sn); vec4 m = texture(uMap, wuv(vP.xz)); o = vec4(haze(shade(vP, rn, c, r.a, 0., m.z * nearShadow(vP + n * .1), m.w * (.6 + .4 * n.y)), vP), 0.); }`;

// ---- bikes, rider, props ----
export const partVS = head + `layout(location=0) in vec3 aPos; layout(location=1) in vec3 aNor; layout(location=2) in vec3 aCol; layout(location=3) in vec3 aMat; uniform mat4 uVP, uM; out vec3 vP, vN, vC, vM, vL;
void main(){ vL = aPos; vP = (uM * vec4(aPos, 1.)).xyz; vN = mat3(uM) * aNor; vC = aCol; vM = aMat; gl_Position = uVP * vec4(vP, 1.); }`;
export const partFS = head + mapping + common + `in vec3 vP, vN, vC, vM, vL; out vec4 o; uniform float uMud, uMask;
void main(){   // vM: metalness, roughness, wear
  vec3 n = normalize(vN); if (!gl_FrontFacing) n = -n; vec3 w = abs(n);
  vec4 a = w.x > .6 ? texture(uNoise, vL.zy * 1.9) : w.y > .6 ? texture(uNoise, vL.xz * 1.9) : texture(uNoise, vL.xy * 1.9), b = w.x > .6 ? texture(uNoise, vL.zy * vec2(9., 1.3)) : w.y > .6 ? texture(uNoise, vL.xz * vec2(1.3, 9.)) : texture(uNoise, vL.xy * vec2(1.3, 9.));
  float metal = vM.x, rough = vM.y; vec3 c = vC;
  if (vM.z > 0.) {   // chipped paint, brushed scratches, heat and rust
    float chip = smoothstep(.62, .66, a.r * .7 + b.r * .5 + vM.z * .22 - .12) * step(.02, vM.z), scr = smoothstep(.60, .80, b.r) * vM.z; 
    c = mix(c, vec3(.56, .55, .53), chip * .9 * (1. - metal * .6)); metal = mix(metal, 1., chip); rough = clamp(rough + (b.r - .5) * .35 * vM.z - scr * .12, .1, 1.);
    float rust = smoothstep(.52, .7, a.g * .5 + a.r * .55) * vM.z * metal; c = mix(c, vec3(.24, .10, .04), rust * .55); rough = mix(rough, .85, rust * .6); n = normalize(n + vec3(b.b - .5, a.a - .5, b.a - .5) * .16 * vM.z);
  }
  float mud = smoothstep(.72, .28, vL.y * .9 + (1. - uMud) * 1.1 - (a.r - .5) * .9) * uMud; c = mix(c, vec3(.17, .115, .07) * (.7 + .6 * a.r), mud * .92); metal *= 1. - mud; rough = mix(rough, .93, mud);
  float s = texture(uMap, wuv(vP.xz)).z * nearShadow(vP + n * .03); vec3 r = shade(vP, n, c, rough, metal, s, .55 + .45 * n.y * .5 + .22); if (vM.y < 0.) r = vC * 9.; o = vec4(haze(r, vP), uMask); }`;
export const depthPartVS = head + `layout(location=0) in vec3 aPos; uniform mat4 uVP, uM; void main(){ gl_Position = uVP * uM * vec4(aPos, 1.); }`;
export const puffVS = head + `layout(location=4) in vec4 iA; layout(location=5) in vec4 iB; uniform mat4 uVP; uniform vec3 uR, uU; out vec2 vQ; out vec3 vP; out vec4 vC; void main(){ vec2 q = vec2(gl_VertexID & 1, gl_VertexID >> 1) * 2. - 1.; vQ = q; vC = iB; vP = iA.xyz + (uR * q.x + uU * q.y) * iA.w; gl_Position = uVP * vec4(vP, 1.); }`;
export const puffFS = head + common + `in vec2 vQ; in vec3 vP; in vec4 vC; out vec4 o; void main(){ float r = dot(vQ, vQ), a = smoothstep(1., .1, r + (texture(uNoise, vQ * .12 + vP.xz * .05).r - .5) * .9) * vC.a; if (a < .01) discard; o = vec4(haze(vC.rgb * (uSunCol * .3 * nearShadow(vP) + sky(vec3(0., 1., 0.), 5.)), vP), a); }`;

// ---- sky and clouds ----
export const skyDrawFS = head + skyFn + `in vec2 vUV; out vec4 o; uniform mat4 uInv; uniform vec3 uCam, uSun, uSunCol; void main(){ vec4 p = uInv * vec4(vUV * 2. - 1., 1., 1.); vec3 d = normalize(p.xyz / p.w - uCam); vec3 c = sky(d, 0.); float m = dot(d, uSun); c += uSunCol * (smoothstep(.99989, .99996, m) * 14. + pow(max(m, 0.), 900.) * .5); o = vec4(c, 0.); }`;
export const cloudFS = head + skyFn + `in vec2 vUV; out vec4 o; uniform mat4 uInv; uniform vec3 uCam, uSun, uSunCol, uCloud; uniform float uTime, uHaze; uniform sampler2D uDepth; uniform sampler3D uVol; uniform int uSteps;
float dens(vec3 p, bool fine){
  float h = (p.y - uCloud.x) / (uCloud.y - uCloud.x); if (h < 0. || h > 1.) return 0.; vec3 q = p + vec3(uTime * 2.6, 0., uTime * 1.1);
  float n = textureLod(uVol, q * vec3(.0031, .0052, .0031), 0.).r, prof = smoothstep(0., .22, h) * smoothstep(1., .35, h), d = n - 1. + uCloud.z * (.35 + .65 * prof) ; if (d <= 0.) return 0.;
  if (fine) d -= (1. - textureLod(uVol, q * .0165, 0.).r) * .26 * (1.1 - d); return max(d, 0.) * prof * 2.4;
}
void main(){
  vec4 p = uInv * vec4(vUV * 2. - 1., 1., 1.); vec3 d = normalize(p.xyz / p.w - uCam); float z = texture(uDepth, vUV).r; vec4 q = uInv * vec4(vUV * 2. - 1., z * 2. - 1., 1.); float far = z >= 1. ? 3200. : distance(q.xyz / q.w, uCam);
  float dy = abs(d.y) < 1e-4 ? 1e-4 : d.y, a = (uCloud.x - uCam.y) / dy, b = (uCloud.y - uCam.y) / dy, t0 = max(0., min(a, b)), t1 = min(far, min(max(a, b), 3200.)); if (t1 <= t0) { o = vec4(0., 0., 0., 1.); return; }
  float len = t1 - t0, j = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(.06711056, .00583715)))), mu = dot(d, uSun); vec3 c = vec3(0.); float T = 1., wd = 0., ws = 0.;
  float ph = mix(.32 * (1. - .42) / pow(1.42 - 1.29 * mu, 1.5), .08, .45) + .035; vec3 amb = sky(vec3(0., 1., 0.), 5.); float prev = 0.;
  for (int i = 0; i < uSteps; i++){
    float f = (float(i) + j) / float(uSteps), t = t0 + len * f * (len > 300. ? f * .6 + .4 : 1.), nx = min(1., f + 1. / float(uSteps)), st = len * ((nx * (len > 300. ? nx * .6 + .4 : 1.)) - f * (len > 300. ? f * .6 + .4 : 1.));
    vec3 s = uCam + d * t; float n = dens(s, t < 900.); if (n <= .004) continue;
    float l = dens(s + uSun * 9., false) * 14. + dens(s + uSun * 30., false) * 30.; float e = n * .042 * st, tr = exp(-e), h = (s.y - uCloud.x) / (uCloud.y - uCloud.x);
    vec3 lum = uSunCol * ph * (exp(-l * .05) + .28 * exp(-l * .012)) * (1. - .55 * exp(-n * 9.)) * 1.5 + amb * (.55 + .6 * h); c += lum * T * (1. - tr); wd += t * T * (1. - tr); ws += T * (1. - tr); T *= tr; if (T < .02) break;
  }
  if (ws > 0.) { float D = wd / ws; float ex = exp(-uHaze * D * .55); c = c * ex + sky(normalize(vec3(d.x, max(d.y, 0.) + .05, d.z)), 2.) * (1. - ex) * (1. - T); }
  o = vec4(c, T);
}`;

// ---- film look ----
export const composeFS = head + `in vec2 vUV; out vec4 o; uniform sampler2D uSrc, uCloudTex, uDepth; uniform vec2 uLow;
float lin(float z){ return .3 / (1.00005 - z); }
void main(){ vec4 c = texture(uSrc, vUV); float z = lin(texture(uDepth, vUV).r); vec2 p = vUV * uLow - .5, f = fract(p); ivec2 i = ivec2(floor(p)), m = ivec2(uLow) - 1; vec4 s = vec4(0.); float w = 1e-5;
  for (int k = 0; k < 4; k++){ ivec2 q = clamp(i + ivec2(k & 1, k >> 1), ivec2(0), m); vec2 g = mix(1. - f, f, vec2(k & 1, k >> 1)); float zz = lin(texture(uDepth, (vec2(q) + .5) / uLow).r), ww = g.x * g.y / (.002 + abs(z - zz) / z) + 1e-6; s += texelFetch(uCloudTex, q, 0) * ww; w += ww; }
  s /= w; o = vec4(min(c.rgb * s.a + s.rgb, 60.), c.a); }`;
export const softenFS = head + `in vec2 vUV; out vec4 o; uniform sampler2D uSrc, uDepth; float lin(float z){ return .3 / (1.00005 - z); }   // averages the cloud noise without crossing edges
void main(){ ivec2 i = ivec2(gl_FragCoord.xy), sz = textureSize(uSrc, 0); float z = lin(texture(uDepth, vUV).r), w = 0.; vec4 s = vec4(0.); for (int x = -2; x < 3; x++) for (int y = -2; y < 3; y++){ ivec2 q = clamp(i + ivec2(x, y), ivec2(0), sz - 1); float d = lin(texture(uDepth, (vec2(q) + .5) / vec2(sz)).r), k = float((3 - abs(x)) * (3 - abs(y))) / (.02 + abs(d - z) / min(d, z)); s += texelFetch(uSrc, q, 0) * k; w += k; } o = s / w; }`;
export const downFS = head + `in vec2 vUV; out vec4 o; uniform sampler2D uSrc; uniform float uFirst; void main(){ vec2 t = .5 / vec2(textureSize(uSrc, 0)); vec3 c = texture(uSrc, vUV).rgb * 4.; c += texture(uSrc, vUV + t * vec2(2., 2.)).rgb; c += texture(uSrc, vUV + t * vec2(-2., 2.)).rgb; c += texture(uSrc, vUV + t * vec2(2., -2.)).rgb; c += texture(uSrc, vUV - t * 2.).rgb; c /= 8.; if (uFirst > 0.) { float l = max(c.r, max(c.g, c.b)); c *= smoothstep(uFirst, uFirst * 3., l); c = min(c, 24.); } o = vec4(c, 1.); }`;
export const upFS = head + `in vec2 vUV; out vec4 o; uniform sampler2D uSrc; void main(){ vec2 t = 1. / vec2(textureSize(uSrc, 0)); vec3 c = vec3(0.); for (int x = -1; x < 2; x++) for (int y = -1; y < 2; y++) c += texture(uSrc, vUV + t * vec2(x, y)).rgb * float((2 - abs(x)) * (2 - abs(y))); o = vec4(c / 16. * .8, 1.); }`;
export const gradeFS = head + `in vec2 vUV; out vec4 o; uniform sampler2D uSrc, uDepth, uBloom; uniform mat4 uInv, uPrev; uniform float uBlur, uExposure, uTime, uAspect, uWarm; uniform int uTaps;
vec3 aces(vec3 x){ return clamp((x * (2.51 * x + .03)) / (x * (2.43 * x + .59) + .14), 0., 1.); }
void main(){
  vec4 c = texture(uSrc, vUV); vec3 s = c.rgb;
  if (uBlur > 0. && c.a < .5) {   // camera motion, rebuilt from depth. The bike stays sharp.
    vec4 p = uInv * vec4(vUV * 2. - 1., texture(uDepth, vUV).r * 2. - 1., 1.), q = uPrev * vec4(p.xyz / p.w, 1.); vec2 v = (vUV - (q.xy / q.w * .5 + .5)) * uBlur; float l = length(v); v *= min(1., .05 / max(l, 1e-5)); float w = 1., j = fract(52.98 * fract(dot(gl_FragCoord.xy, vec2(.0671, .00584)))) - .5;
    if (l > .0008) for (int i = 0; i < uTaps; i++){ vec4 k = texture(uSrc, clamp(vUV + v * ((float(i) + .5 + j) / float(uTaps) - .5), .001, .999)); float a = 1. - step(.5, k.a); s += min(k.rgb, 12.) * a; w += a; } s /= w; }
  s += texture(uBloom, vUV).rgb * .10; s *= uExposure;
  vec2 u = (vUV - .5) * vec2(min(uAspect, 1.5), 1.); s *= 1. - .42 * smoothstep(.25, .95, length(u));
  s = aces(s); float l = dot(s, vec3(.2126, .7152, .0722));
  s = mix(s, s * vec3(.90, 1.0, 1.10), (1. - smoothstep(0., .45, l)) * .75); s = mix(s, s * mix(vec3(1.), vec3(1.07, 1.0, .88), uWarm), smoothstep(.35, .9, l));   // teal shadows, warm highlights
  s = mix(vec3(dot(s, vec3(.2126, .7152, .0722))), s, 1.10); s = mix(s, s * s * (3. - 2. * s), .28); s = pow(max(s, 0.), vec3(1. / 2.2));
  s += (fract(sin(dot(gl_FragCoord.xy + fract(uTime) * 91., vec2(12.9898, 78.233))) * 43758.5453) - .5) * .022; o = vec4(s, dot(s, vec3(.299, .587, .114)));
}`;
export const fxaaFS = head + `in vec2 vUV; out vec4 o; uniform sampler2D uSrc; void main(){ vec2 t = 1. / vec2(textureSize(uSrc, 0)); vec4 m = texture(uSrc, vUV); float a = texture(uSrc, vUV + vec2(-1., -1.) * t).a, b = texture(uSrc, vUV + vec2(1., -1.) * t).a, c = texture(uSrc, vUV + vec2(-1., 1.) * t).a, d = texture(uSrc, vUV + t).a, lo = min(m.a, min(min(a, b), min(c, d))), hi = max(m.a, max(max(a, b), max(c, d)));
  if (hi - lo < max(.03, hi * .11)) { o = vec4(m.rgb, 1.); return; } vec2 g = vec2(-((a + b) - (c + d)), (a + c) - (b + d)); float k = 1. / (min(abs(g.x), abs(g.y)) + max((a + b + c + d) * .03125, .0078)); g = clamp(g * k, -8., 8.) * t;
  vec3 A = .5 * (texture(uSrc, vUV - g / 6.).rgb + texture(uSrc, vUV + g / 6.).rgb), B = A * .5 + .25 * (texture(uSrc, vUV - g * .5).rgb + texture(uSrc, vUV + g * .5).rgb); float l = dot(B, vec3(.299, .587, .114)); o = vec4(l < lo || l > hi ? A : B, 1.); }`;
