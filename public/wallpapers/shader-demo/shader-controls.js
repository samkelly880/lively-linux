'use strict';

var SHADER_SPEED_MIN = 0.2;
var SHADER_SPEED_MAX = 2;
var SHADER_WARP_DECAY_SECONDS = 0.6;
var SHADER_DT_CAP = 0.05;
var SHADER_PALETTE_MAX = 3;

var SHADER_PALETTES = [
  { a: [0.02, 0.03, 0.1], b: [0.18, 0.05, 0.4], c: [0.45, 0.75, 1] },
  { a: [0.08, 0.01, 0], b: [0.55, 0.1, 0.02], c: [1, 0.55, 0.15] },
  { a: [0.01, 0.04, 0.08], b: [0.05, 0.25, 0.4], c: [0.7, 0.95, 1] },
  { a: [0.06, 0, 0.08], b: [0.45, 0.02, 0.35], c: [1, 0.4, 0.85] },
];

function clampShaderValue(value, min, max) {
  var n = Number(value);
  if (!isFinite(n)) return min;
  if (n < min) return min;
  if (n > max) return max;
  return n;
}

function copyRgb(rgb) {
  return [rgb[0], rgb[1], rgb[2]];
}

function applyPaletteColors(state, index) {
  var pal = SHADER_PALETTES[index];
  state.palette = index;
  state.colorA = copyRgb(pal.a);
  state.colorB = copyRgb(pal.b);
  state.colorC = copyRgb(pal.c);
}

function createShaderMouse(width, height) {
  return {
    lastXy: [width * 0.5, height * 0.5],
    warpStrength: 0,
    z: -1,
  };
}

function createShaderState(width, height) {
  var mouse = createShaderMouse(width, height);
  var state = {
    iTime: 0,
    lastNow: 0,
    speed: 1,
    palette: 0,
    colorA: copyRgb(SHADER_PALETTES[0].a),
    colorB: copyRgb(SHADER_PALETTES[0].b),
    colorC: copyRgb(SHADER_PALETTES[0].c),
    lastXy: mouse.lastXy,
    warpStrength: mouse.warpStrength,
    z: mouse.z,
  };
  return state;
}

function applyShaderProperty(state, name, val) {
  if (!state) return state;
  if (name === 'speed') {
    state.speed = clampShaderValue(val, SHADER_SPEED_MIN, SHADER_SPEED_MAX);
    return state;
  }
  if (name === 'palette') {
    var index = Math.floor(Number(val));
    if (!isFinite(index) || index < 0 || index > SHADER_PALETTE_MAX) index = 0;
    applyPaletteColors(state, index);
    return state;
  }
  return state;
}

function shouldPauseShader(visibilityState) {
  return visibilityState !== 'visible';
}

function capShaderDt(dtSeconds) {
  var dt = Number(dtSeconds);
  if (!(dt > 0)) return 0;
  if (dt > SHADER_DT_CAP) return SHADER_DT_CAP;
  return dt;
}

function tickShaderClock(state, dtSeconds) {
  if (!state) return 0;
  state.iTime += dtSeconds * state.speed;
  return state.iTime;
}

function tickShaderWarp(state, dtSeconds) {
  if (!state) return 0;
  if (state.z > 0) return state.warpStrength;
  var next = state.warpStrength - dtSeconds / SHADER_WARP_DECAY_SECONDS;
  state.warpStrength = next > 0 ? next : 0;
  return state.warpStrength;
}

function moveShaderMouse(state, x, y) {
  state.lastXy[0] = x;
  state.lastXy[1] = y;
  state.warpStrength = 1;
  state.z = 1;
  return state;
}

function leaveShaderMouse(state) {
  state.z = -1;
  return state;
}

function shaderMouseVec4(state) {
  return [state.lastXy[0], state.lastXy[1], state.z, 1];
}

function shaderPixelScale(devicePixelRatio) {
  var dpr = Number(devicePixelRatio);
  if (!(dpr > 0)) dpr = 1;
  return dpr < 2 ? dpr : 2;
}

function shaderBackingStoreSize(clientWidth, clientHeight, devicePixelRatio) {
  var scale = shaderPixelScale(devicePixelRatio);
  return {
    width: Math.floor(clientWidth * scale),
    height: Math.floor(clientHeight * scale),
  };
}

function shaderPointerToBuffer(offsetX, offsetY, canvasHeight, devicePixelRatio) {
  var scale = shaderPixelScale(devicePixelRatio);
  return {
    x: offsetX * scale,
    y: canvasHeight - offsetY * scale,
  };
}
