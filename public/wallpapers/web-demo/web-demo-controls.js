'use strict';

var WEB_DEMO_SPEED_MIN = 0.2;
var WEB_DEMO_SPEED_MAX = 2;
var WEB_DEMO_DEFAULT_SPEED = 1;
var WEB_DEMO_DEFAULT_ACCENT = '#4ea1ff';
var WEB_DEMO_BASE_DURATION_A = 12;
var WEB_DEMO_BASE_DURATION_B = 9;
var WEB_DEMO_FOLLOW_EASING = 0.12;

function clampWebDemoSpeed(value) {
  var n = Number(value);
  if (!isFinite(n)) return WEB_DEMO_DEFAULT_SPEED;
  if (n < WEB_DEMO_SPEED_MIN) return WEB_DEMO_SPEED_MIN;
  if (n > WEB_DEMO_SPEED_MAX) return WEB_DEMO_SPEED_MAX;
  return n;
}

function createWebDemoState() {
  return {
    speed: WEB_DEMO_DEFAULT_SPEED,
    accent: WEB_DEMO_DEFAULT_ACCENT,
    pointerX: 0,
    pointerY: 0,
    followX: 0,
    followY: 0,
    targetFollowX: 0,
    targetFollowY: 0,
  };
}

function applyWebDemoProperty(state, name, val) {
  if (!state) return state;
  if (name === 'speed') {
    state.speed = clampWebDemoSpeed(val);
    return state;
  }
  if (name === 'accent') {
    if (typeof val === 'string' && val.length > 0) state.accent = val;
    return state;
  }
  return state;
}

function moveWebDemoPointer(state, x, y, viewportWidth, viewportHeight) {
  if (!state) return state;
  var nx = Number(x);
  var ny = Number(y);
  if (!isFinite(nx) || !isFinite(ny)) return state;
  state.pointerX = nx;
  state.pointerY = ny;
  var width = Number(viewportWidth);
  var height = Number(viewportHeight);
  if (!isFinite(width) || !isFinite(height) || width <= 0 || height <= 0) {
    state.targetFollowX = nx;
    state.targetFollowY = ny;
    return state;
  }
  state.targetFollowX = (nx - width * 0.5) * 0.2;
  state.targetFollowY = (ny - height * 0.5) * 0.2;
  return state;
}

function tickWebDemoFollow(state) {
  if (!state) return state;
  state.followX += (state.targetFollowX - state.followX) * WEB_DEMO_FOLLOW_EASING;
  state.followY += (state.targetFollowY - state.followY) * WEB_DEMO_FOLLOW_EASING;
  return state;
}

function webDemoDurationSeconds(speed, base) {
  return base / clampWebDemoSpeed(speed);
}
