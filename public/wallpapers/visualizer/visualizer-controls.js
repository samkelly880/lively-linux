'use strict';

var VISUALIZER_BAND_COUNT = 128;
var VISUALIZER_BAR_COUNT = 64;
var VISUALIZER_STALE_MS = 250;
var VISUALIZER_SILENCE = 0.03;
var VISUALIZER_SENSITIVITY_MIN = 0.2;
var VISUALIZER_SENSITIVITY_MAX = 3;
var VISUALIZER_DEFAULT_SENSITIVITY = 1;
var VISUALIZER_DEFAULT_COLOUR = '#4ea1ff';
var VISUALIZER_COLOUR_PATTERN = /^#[0-9a-fA-F]{6}$/;
var VISUALIZER_IDLE_EASE_IN = 0.16;
var VISUALIZER_IDLE_MAX_DT = 100;

function clampVisualizerSensitivity(value) {
  var n = Number(value);
  if (!isFinite(n)) return VISUALIZER_DEFAULT_SENSITIVITY;
  if (n < VISUALIZER_SENSITIVITY_MIN) return VISUALIZER_SENSITIVITY_MIN;
  if (n > VISUALIZER_SENSITIVITY_MAX) return VISUALIZER_SENSITIVITY_MAX;
  return n;
}

function createVisualizerState() {
  var bands = [];
  var i;
  for (i = 0; i < VISUALIZER_BAND_COUNT; i++) bands.push(0);
  return {
    sensitivity: VISUALIZER_DEFAULT_SENSITIVITY,
    colour: VISUALIZER_DEFAULT_COLOUR,
    bands: bands,
    lastAudioAt: 0,
    idleMix: 1,
    idleElapsed: 0,
    idleAt: 0,
    reducedMotion: false,
  };
}

function applyVisualizerProperty(state, name, val) {
  if (!state) return state;
  if (name === 'sensitivity') {
    state.sensitivity = clampVisualizerSensitivity(val);
    return state;
  }
  if (name === 'colour') {
    if (typeof val === 'string' && VISUALIZER_COLOUR_PATTERN.test(val)) state.colour = val;
    return state;
  }
  return state;
}

function applyVisualizerAudio(state, bands, nowMs) {
  if (!state || !bands || bands.length !== VISUALIZER_BAND_COUNT) return state;
  var i;
  var n;
  for (i = 0; i < VISUALIZER_BAND_COUNT; i++) {
    n = Number(bands[i]);
    state.bands[i] = isFinite(n) ? n : 0;
  }
  var stamp = Number(nowMs);
  state.lastAudioAt = isFinite(stamp) ? stamp : 0;
  return state;
}

function audioIsStale(nowMs, lastAudioAt) {
  if (!isFinite(lastAudioAt) || lastAudioAt <= 0) return true;
  if (!isFinite(nowMs)) return true;
  return nowMs - lastAudioAt > VISUALIZER_STALE_MS;
}

function visualizerIdleHeight(index, elapsedMs, reducedMotion) {
  var t = reducedMotion ? 0 : Number(elapsedMs) / 1000;
  if (!isFinite(t)) t = 0;
  var phase = index * 0.22 + t * 0.7;
  return 0.06 + 0.05 * (0.5 + 0.5 * Math.sin(phase));
}

function advanceVisualizerIdleElapsed(state, nowMs) {
  var now = Number(nowMs);
  if (!isFinite(now)) now = 0;
  var prev = Number(state.idleAt);
  if (!isFinite(prev) || prev <= 0) {
    state.idleAt = now;
    return state.idleElapsed;
  }
  var dt = now - prev;
  state.idleAt = now;
  if (dt > 0 && dt <= VISUALIZER_IDLE_MAX_DT) {
    state.idleElapsed += dt;
  }
  return state.idleElapsed;
}

function maxVisualizerBand(state) {
  var max = 0;
  var i;
  for (i = 0; i < VISUALIZER_BAND_COUNT; i++) {
    if (state.bands[i] > max) max = state.bands[i];
  }
  return max;
}

function visualizerBarHeights(state, nowMs) {
  var heights = [];
  var i;
  var stale = audioIsStale(nowMs, state.lastAudioAt);
  var reduced = !!state.reducedMotion;
  var liveLoud = !stale && maxVisualizerBand(state) >= VISUALIZER_SILENCE;
  if (liveLoud && !reduced) {
    state.idleMix = 0;
  } else {
    state.idleMix += (1 - state.idleMix) * VISUALIZER_IDLE_EASE_IN;
    if (state.idleMix > 0.998) state.idleMix = 1;
  }
  var sensitivity = state.sensitivity;
  var mix = reduced && stale ? 1 : state.idleMix;
  var elapsed = advanceVisualizerIdleElapsed(state, nowMs);
  for (i = 0; i < VISUALIZER_BAR_COUNT; i++) {
    var avg = (state.bands[i * 2] + state.bands[i * 2 + 1]) * 0.5;
    var liveH = Math.min(1, avg * sensitivity);
    var idleH = Math.min(1, visualizerIdleHeight(i, elapsed, reduced) * sensitivity);
    var h = liveH * (1 - mix) + idleH * mix;
    if (h < 0) h = 0;
    if (h > 1) h = 1;
    heights.push(h);
  }
  return heights;
}

function shouldPauseVisualizer(visibilityState) {
  return visibilityState === 'hidden' || visibilityState === 'prerender';
}
