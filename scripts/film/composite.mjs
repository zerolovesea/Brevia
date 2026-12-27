import { panel, shotAt } from './scene.mjs';

const canvas = document.querySelector('canvas');
const width = Number(new URLSearchParams(location.search).get('width'));
canvas.width = width;
canvas.height = (width * panel.height) / panel.width;
const gl = canvas.getContext('webgl2', { alpha: false, antialias: false });
if (!gl?.getExtension('EXT_color_buffer_float')) throw new Error('WebGL2 RGBA16F 不可用');
gl.getExtension('OES_texture_float_linear');
gl.viewport(0, 0, canvas.width, canvas.height);

const vertex = `#version 300 es
out vec2 uv;
void main() {
  vec2 p = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2);
  uv = p;
  gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0);
}`;

const common = `#version 300 es
precision highp float;
in vec2 uv;
out vec4 outputColor;
uniform vec2 resolution;
uniform sampler2D image;
`;

const scene = `
uniform vec2 panelSize;
uniform vec2 aim;
uniform vec2 focus;
uniform vec3 camera;
uniform float roll;

float screenEdge(vec2 p) {
  const float radius = 18.0;
  vec2 q = abs(p) - panelSize * 0.5 + radius;
  return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - radius;
}
void main() {
  float elevation = camera.y;
  float azimuth = camera.z;
  vec3 look = vec3(aim.x, -aim.y, 0.0);
  vec3 offset = vec3(sin(azimuth) * cos(elevation),
                    -cos(azimuth) * cos(elevation), sin(elevation));
  vec3 eye = look + camera.x * offset;
  vec3 forward = -offset;
  vec3 right = normalize(cross(forward, vec3(0, 0, 1)));
  vec3 up = cross(right, forward);
  vec2 p = 2.0 * uv - 1.0;
  p.x *= resolution.x / resolution.y;
  p = mat2(cos(roll), sin(roll), -sin(roll), cos(roll)) * p;
  vec3 ray = normalize(forward + tan(radians(17.0)) * (p.x * right + p.y * up));

  vec3 hit = eye + ray * (-eye.z / ray.z);
  vec2 xy = hit.xy * vec2(1, -1);
  float edge = screenEdge(xy - panelSize * 0.5);
  vec3 deskHit = eye + ray * ((-36.0 - eye.z) / ray.z);
  float deskEdge = screenEdge(deskHit.xy * vec2(1, -1) - panelSize * 0.5);
  float shadow = smoothstep(-18.0, 76.0, deskEdge);
  float around = exp(-length(deskHit.xy - look.xy) / 870.0);
  vec3 desk = vec3(0.0009 + 0.0014 * shadow * around);

  vec3 ui = texture(image, clamp(xy / panelSize, 0.0, 1.0)).rgb * 0.96;
  float radius = length(xy - focus + vec2(260, 200)) / 620.0;
  float warmRing = exp(-pow((radius - 0.69) * 4.8, 2.0));
  float warmFill = exp(-pow(radius * 1.4, 2.0));
  vec3 warm = vec3(1.0, 0.59, 0.32);
  float fresnel = pow(1.0 - abs(ray.z), 4.0);
  float bezel = 1.0 - smoothstep(0.45, 2.05, abs(edge + 0.8));
  vec3 glass = ui + warm * (0.0045 * warmFill + 0.0065 * warmRing)
                + vec3(fresnel * 0.035) + mix(vec3(0.12), warm * 0.23, warmFill) * bezel;

  // 轻微倾斜焦平面，保留斜拍透视，同时让一行文字有足够清晰的长度。
  vec3 focusNormal = normalize(forward * vec3(0.08, 1.0, 1.0));
  float distanceToFocus = dot(vec3(focus.x, -focus.y, 0.0) - eye, focusNormal);
  float glassMask = 1.0 - smoothstep(-0.65, 0.65, edge);
  vec3 surface = mix(deskHit, hit, glassMask);
  float depth = dot(surface - eye, focusNormal) / distanceToFocus;
  outputColor = vec4(mix(desk, glass, glassMask), depth);
}`;

const depthOfField = `
uniform float defocus;

float circle(float depth) {
  float delta = max(0.0, abs(depth - 1.0) - 0.012 / defocus);
  // 接缝时镜头整体脱焦，原焦平面上的字也需要模糊。
  float seamBlur = (defocus - 1.0) * 0.009;
  return min(0.045, length(vec2(delta * 0.21 * defocus, seamBlur))) * resolution.x;
}
void main() {
  vec4 center = textureLod(image, uv, 0.0);
  float centerRadius = circle(center.a);
  float search = max(centerRadius, resolution.x * 0.026);
  float centerLod = log2(1.0 + centerRadius) * 0.52;
  float total = 1.0;
  vec3 sum = textureLod(image, uv, centerLod).rgb;
  for (int i = 0; i < 192; i++) {
    float n = float(i) + 0.5;
    float angle = n * 2.39996323;
    float offset = sqrt(n / 192.0) * search;
    vec2 sampleUV = uv + vec2(cos(angle), sin(angle)) * offset / resolution;
    float depth = textureLod(image, sampleUV, 0.0).a;
    float radius = circle(depth);
    float feather = max(0.75, radius * 0.15);
    float coverage = smoothstep(offset, offset + feather, radius);
    float foreground = 1.0 - smoothstep(0.004, 0.032, depth - center.a);
    float area = max(radius, max(centerRadius, 1.0));
    float weight = coverage * foreground * (search * search) / (area * area);
    sum += weight * textureLod(image, sampleUV, log2(1.0 + radius) * 0.52).rgb;
    total += weight;
  }
  outputColor = vec4(sum / total, center.a);
}`;

const grade = `
uniform float exposure;
uniform uint seed;

vec3 bloom(float level) {
  vec3 color = textureLod(image, uv, level).rgb;
  float peak = max(color.r, max(color.g, color.b));
  return color * (max(peak - 0.22, 0.0) / max(peak, 0.001));
}
float noise(uvec2 p, uint salt) {
  uint k = p.x * 1597334677u ^ p.y * 3812015801u ^ salt * 2798796415u;
  k ^= k >> 16u;
  k *= 2246822519u;
  k ^= k >> 13u;
  return float(k) * (1.0 / 4294967296.0);
}
void main() {
  vec3 light = textureLod(image, uv, 0.0).rgb
             + bloom(3.0) * 0.24 + bloom(5.0) * 0.13 + bloom(7.0) * 0.08;
  vec2 off = uv * 2.0 - 1.0;
  float vignette = 1.0 - 0.6 * smoothstep(0.32, 1.42, length(off));
  vec3 x = light * (1.75 * exposure * vignette);
  vec3 mapped = clamp((x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14), 0.0, 1.0);
  vec3 srgb = mix(mapped * 12.92, 1.055 * pow(mapped, vec3(1.0 / 2.4)) - 0.055,
                  greaterThan(mapped, vec3(0.0031308)));
  srgb *= mix(0.12, 1.0, smoothstep(0.15, 0.38, exposure));
  float luma = dot(srgb, vec3(0.2126, 0.7152, 0.0722));
  uvec2 pixel = uvec2(gl_FragCoord.xy);
  float grain = noise(pixel, seed * 2u) + noise(pixel, seed * 2u + 1u) - 1.0;
  outputColor = vec4(srgb + (0.05 * grain * (0.06 + sqrt(luma) * (1.0 - 0.65 * luma))), 1.0);
}`;

function shader(type, source) {
  const result = gl.createShader(type);
  gl.shaderSource(result, source);
  gl.compileShader(result);
  if (!gl.getShaderParameter(result, gl.COMPILE_STATUS))
    throw new Error(gl.getShaderInfoLog(result));
  return result;
}

function program(source) {
  const result = gl.createProgram();
  gl.attachShader(result, shader(gl.VERTEX_SHADER, vertex));
  gl.attachShader(result, shader(gl.FRAGMENT_SHADER, common + source));
  gl.linkProgram(result);
  if (!gl.getProgramParameter(result, gl.LINK_STATUS))
    throw new Error(gl.getProgramInfoLog(result));
  return result;
}

function makeTexture() {
  const texture = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, texture);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  return texture;
}

function target() {
  const texture = makeTexture();
  const framebuffer = gl.createFramebuffer();
  const levels = 1 + Math.floor(Math.log2(canvas.width));
  gl.texStorage2D(gl.TEXTURE_2D, levels, gl.RGBA16F, canvas.width, canvas.height);
  gl.bindFramebuffer(gl.FRAMEBUFFER, framebuffer);
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, texture, 0);
  if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE)
    throw new Error('RGBA16F framebuffer 无法写入');
  return { texture, framebuffer };
}

function draw(program, input, output, uniforms) {
  gl.useProgram(program);
  gl.bindTexture(gl.TEXTURE_2D, input);
  gl.bindFramebuffer(gl.FRAMEBUFFER, output?.framebuffer ?? null);
  const set = (key, type, values) => {
    gl[`uniform${type}`](gl.getUniformLocation(program, key), ...values);
  };
  set('resolution', '2f', [canvas.width, canvas.height]);
  for (const [key, [type, ...values]] of Object.entries(uniforms)) set(key, type, values);
  gl.drawArrays(gl.TRIANGLES, 0, 3);
  if (output) {
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.bindTexture(gl.TEXTURE_2D, output.texture);
    gl.generateMipmap(gl.TEXTURE_2D);
  }
}

const sceneProgram = program(scene);
const depthProgram = program(depthOfField);
const gradeProgram = program(grade);
const sceneResult = target();
const depthResult = target();
const ui = makeTexture();
const rad = (degrees) => (degrees / 180) * Math.PI;

window.renderFrame = async (t, index) => {
  const frame = new Image();
  frame.src = './frame.png?' + index;
  await frame.decode();
  gl.bindTexture(gl.TEXTURE_2D, ui);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.SRGB8_ALPHA8, gl.RGBA, gl.UNSIGNED_BYTE, frame);
  gl.generateMipmap(gl.TEXTURE_2D);

  const shot = shotAt(t);
  draw(sceneProgram, ui, sceneResult, {
    panelSize: ['2f', panel.width, panel.height],
    aim: ['2f', ...shot.aim],
    focus: ['2f', ...shot.focus],
    camera: ['3f', shot.distance, rad(shot.elevation), rad(shot.azimuth)],
    roll: ['1f', rad(-3)],
  });
  draw(depthProgram, sceneResult.texture, depthResult, { defocus: ['1f', shot.defocus] });
  draw(gradeProgram, depthResult.texture, null, {
    exposure: ['1f', shot.exposure],
    seed: ['1ui', shot.seed],
  });
  const error = gl.getError();
  if (error !== gl.NO_ERROR) throw new Error(`WebGL 合成失败 (${error})`);

  const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/png'));
  if (!blob) throw new Error('无法读出合成帧');
  const reader = new FileReader();
  window.frameData = await new Promise((resolve, reject) => {
    reader.onload = () => resolve(reader.result.split(',')[1]);
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
  return window.frameData.length;
};

const debug = gl.getExtension('WEBGL_debug_renderer_info');
window.filmRenderer = gl.getParameter(debug?.UNMASKED_RENDERER_WEBGL ?? gl.RENDERER);
