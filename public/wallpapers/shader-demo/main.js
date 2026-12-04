'use strict';

(function () {
  var canvas = document.getElementById('gl');
  var fallback = document.querySelector('.fallback');
  if (!canvas) return;

  function showFallback() {
    canvas.remove();
    if (fallback) fallback.hidden = false;
  }

  var glAttrs = { alpha: false, antialias: false, depth: false };
  var gl = canvas.getContext('webgl', glAttrs);
  if (!gl) gl = canvas.getContext('experimental-webgl', glAttrs);
  if (!gl) {
    showFallback();
    return;
  }

  var vsSource = [
    'attribute vec2 aPos;',
    'void main() {',
    '  gl_Position = vec4(aPos, 0.0, 1.0);',
    '}',
  ].join('\n');

  var fsSource = [
    'precision mediump float;',
    '#ifdef GL_FRAGMENT_PRECISION_HIGH',
    'precision highp float;',
    '#endif',
    'uniform float iTime;',
    'uniform vec3 iResolution;',
    'uniform vec4 iMouse;',
    'uniform float uWarp;',
    'uniform vec3 uColorA;',
    'uniform vec3 uColorB;',
    'uniform vec3 uColorC;',
    'float hash(vec2 p) {',
    '  return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);',
    '}',
    'float noise(vec2 p) {',
    '  vec2 i = floor(p);',
    '  vec2 f = fract(p);',
    '  f = f * f * (3.0 - 2.0 * f);',
    '  float a = hash(i);',
    '  float b = hash(i + vec2(1.0, 0.0));',
    '  float c = hash(i + vec2(0.0, 1.0));',
    '  float d = hash(i + vec2(1.0, 1.0));',
    '  return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);',
    '}',
    'float fbm(vec2 p) {',
    '  float v = 0.0;',
    '  float a = 0.5;',
    '  for (int i = 0; i < 4; i++) {',
    '    v += a * noise(p);',
    '    p *= 2.03;',
    '    a *= 0.5;',
    '  }',
    '  return v;',
    '}',
    'void mainImage(out vec4 fragColor, in vec2 fragCoord) {',
    '  vec2 uv = (fragCoord - 0.5 * iResolution.xy) / iResolution.y;',
    '  vec2 well = (iMouse.xy - 0.5 * iResolution.xy) * uWarp / iResolution.y;',
    '  float dist = length(uv - well);',
    '  uv -= well * (0.22 / (dist + 0.22));',
    '  float t = iTime * 0.08;',
    '  vec2 q = uv * 2.15 + vec2(t * 0.07, -t * 0.045);',
    '  vec2 warp = vec2(fbm(q + vec2(0.0, t)), fbm(q + vec2(5.2, -t)));',
    '  float n = fbm(q + 2.35 * warp);',
    '  float ridge = smoothstep(0.22, 0.82, n);',
    '  vec3 col = mix(uColorA, uColorB, ridge);',
    '  col = mix(col, uColorC, pow(ridge, 3.0) * 0.9);',
    '  col += uColorC * 0.14 * pow(fbm(q * 2.8 + t), 5.0);',
    '  vec2 starCell = floor(fragCoord * 0.65);',
    '  float stars = step(0.997, hash(starCell));',
    '  stars *= 0.45 + 0.55 * hash(starCell + 19.0);',
    '  col += vec3(stars);',
    '  col *= 1.0 - 0.32 * length(uv);',
    '  fragColor = vec4(col, 1.0);',
    '}',
    'void main() {',
    '  vec4 color;',
    '  mainImage(color, gl_FragCoord.xy);',
    '  gl_FragColor = color;',
    '}',
  ].join('\n');

  function compile(type, source) {
    var shader = gl.createShader(type);
    if (!shader) return null;
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
      return null;
    }
    return shader;
  }

  var vs = compile(gl.VERTEX_SHADER, vsSource);
  var fs = compile(gl.FRAGMENT_SHADER, fsSource);
  if (!vs || !fs) {
    showFallback();
    return;
  }

  var program = gl.createProgram();
  gl.attachShader(program, vs);
  gl.attachShader(program, fs);
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    showFallback();
    return;
  }

  var buffer = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
  var loc = gl.getAttribLocation(program, 'aPos');
  var timeLoc = gl.getUniformLocation(program, 'iTime');
  var resLoc = gl.getUniformLocation(program, 'iResolution');
  var mouseLoc = gl.getUniformLocation(program, 'iMouse');
  var warpLoc = gl.getUniformLocation(program, 'uWarp');
  var colorALoc = gl.getUniformLocation(program, 'uColorA');
  var colorBLoc = gl.getUniformLocation(program, 'uColorB');
  var colorCLoc = gl.getUniformLocation(program, 'uColorC');

  function bindScene() {
    gl.useProgram(program);
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    gl.enableVertexAttribArray(loc);
    gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
  }

  bindScene();

  var state = createShaderState(canvas.width || canvas.clientWidth, canvas.height || canvas.clientHeight);
  applyShaderProperty(state, 'speed', 1);
  applyShaderProperty(state, 'palette', 0);
  window.livelyPropertyListener = function (name, val) {
    applyShaderProperty(state, name, val);
  };

  var rafId = 0;
  var hasLastNow = false;

  function resize() {
    var size = shaderBackingStoreSize(
      canvas.clientWidth,
      canvas.clientHeight,
      window.devicePixelRatio,
    );
    if (canvas.width !== size.width || canvas.height !== size.height) {
      canvas.width = size.width;
      canvas.height = size.height;
      bindScene();
    }
    gl.viewport(0, 0, canvas.width, canvas.height);
  }

  function uploadUniforms() {
    var width = gl.drawingBufferWidth || canvas.width;
    var height = gl.drawingBufferHeight || canvas.height;
    gl.uniform1f(timeLoc, state.iTime);
    gl.uniform3f(resLoc, width, height, 1);
    var mouse = shaderMouseVec4(state);
    gl.uniform4f(mouseLoc, mouse[0], mouse[1], mouse[2], mouse[3]);
    gl.uniform1f(warpLoc, state.warpStrength);
    gl.uniform3f(colorALoc, state.colorA[0], state.colorA[1], state.colorA[2]);
    gl.uniform3f(colorBLoc, state.colorB[0], state.colorB[1], state.colorB[2]);
    gl.uniform3f(colorCLoc, state.colorC[0], state.colorC[1], state.colorC[2]);
  }

  function scheduleFrame() {
    if (rafId) return;
    rafId = requestAnimationFrame(frame);
  }

  function frame(now) {
    rafId = 0;
    if (shouldPauseShader(document.visibilityState)) return;
    var dt = 0;
    if (hasLastNow) {
      dt = capShaderDt((now - state.lastNow) / 1000);
    }
    hasLastNow = true;
    state.lastNow = now;
    resize();
    tickShaderClock(state, dt);
    tickShaderWarp(state, dt);
    uploadUniforms();
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    if (!shouldPauseShader(document.visibilityState)) scheduleFrame();
  }

  document.addEventListener('visibilitychange', function () {
    if (shouldPauseShader(document.visibilityState)) {
      if (rafId) {
        cancelAnimationFrame(rafId);
        rafId = 0;
      }
      return;
    }
    state.lastNow = 0;
    hasLastNow = false;
    scheduleFrame();
  });

  canvas.addEventListener('pointermove', function (event) {
    var point = shaderPointerToBuffer(
      event.offsetX,
      event.offsetY,
      canvas.height,
      window.devicePixelRatio,
    );
    moveShaderMouse(state, point.x, point.y);
  });

  canvas.addEventListener('pointerleave', function () {
    leaveShaderMouse(state);
  });

  scheduleFrame();
})();
