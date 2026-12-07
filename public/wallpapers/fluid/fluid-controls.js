'use strict';

var FLUID_SPEED_MIN = 0.2;
var FLUID_SPEED_MAX = 2;
var FLUID_COLOR_MIN = 0;
var FLUID_COLOR_MAX = 1;
var FLUID_SPLAT_FORCE_AT_ONE = 6000;
var FLUID_COLOR_UPDATE_AT_ONE = 10;
var FLUID_VELOCITY_DISSIPATION_AT_ONE = 0.2;
var FLUID_SPLAT_RGB_AT_DEFAULT_COLOR = 0.15;
var FLUID_DEFAULT_COLOR_INTENSITY = 0.8;

function clampFluidValue(value, min, max) {
  var n = Number(value);
  if (!isFinite(n)) return min;
  if (n < min) return min;
  if (n > max) return max;
  return n;
}

function applyFluidProperty(config, name, val, supportLinearFiltering) {
  if (!config) return config;
  if (name === 'speed') {
    var speed = clampFluidValue(val, FLUID_SPEED_MIN, FLUID_SPEED_MAX);
    config.speed = speed;
    config.SPLAT_FORCE = FLUID_SPLAT_FORCE_AT_ONE * speed;
    config.COLOR_UPDATE_SPEED = FLUID_COLOR_UPDATE_AT_ONE * speed;
    config.VELOCITY_DISSIPATION = clampFluidValue(
      FLUID_VELOCITY_DISSIPATION_AT_ONE / speed,
      0.1,
      1,
    );
    return config;
  }
  if (name === 'colorIntensity') {
    var intensity = clampFluidValue(val, FLUID_COLOR_MIN, FLUID_COLOR_MAX);
    config.colorIntensity = intensity;
    config.splatRgbScale = FLUID_SPLAT_RGB_AT_DEFAULT_COLOR * (intensity / FLUID_DEFAULT_COLOR_INTENSITY);
    config.BLOOM_INTENSITY = intensity;
    return config;
  }
  if (name === 'bloom') {
    config.BLOOM = (val === true || val === 1) && supportLinearFiltering !== false;
    return config;
  }
  return config;
}

function shouldPauseFluid(visibilityState) {
  return visibilityState !== 'visible';
}

function createFluidSimState() {
  return { hasSplat: false };
}

function noteFluidSplat(state) {
  if (state) state.hasSplat = true;
  return state;
}

function shouldStepFluid(state) {
  return !!(state && state.hasSplat);
}

function createFluidPointer() {
  return {
    id: -1,
    texcoordX: 0,
    texcoordY: 0,
    prevTexcoordX: 0,
    prevTexcoordY: 0,
    deltaX: 0,
    deltaY: 0,
    down: false,
    moved: false,
    armed: false,
    color: { r: 0.15, g: 0, b: 0 },
  };
}

function armFluidPointer(pointer, texcoordX, texcoordY, color) {
  pointer.armed = true;
  pointer.down = true;
  pointer.moved = false;
  pointer.texcoordX = texcoordX;
  pointer.texcoordY = texcoordY;
  pointer.prevTexcoordX = texcoordX;
  pointer.prevTexcoordY = texcoordY;
  pointer.deltaX = 0;
  pointer.deltaY = 0;
  if (color) pointer.color = color;
  return false;
}

function moveFluidPointer(pointer, texcoordX, texcoordY, correctDeltaX, correctDeltaY) {
  if (!pointer.armed) {
    return armFluidPointer(pointer, texcoordX, texcoordY);
  }
  pointer.prevTexcoordX = pointer.texcoordX;
  pointer.prevTexcoordY = pointer.texcoordY;
  pointer.texcoordX = texcoordX;
  pointer.texcoordY = texcoordY;
  pointer.deltaX = correctDeltaX(pointer.texcoordX - pointer.prevTexcoordX);
  pointer.deltaY = correctDeltaY(pointer.texcoordY - pointer.prevTexcoordY);
  pointer.moved = Math.abs(pointer.deltaX) > 0 || Math.abs(pointer.deltaY) > 0;
  return pointer.moved;
}

function disarmFluidPointer(pointer) {
  pointer.armed = false;
  pointer.down = false;
  return pointer;
}

function destroyFBO(gl, fbo) {
  if (!gl || !fbo) return;
  if (fbo.texture) gl.deleteTexture(fbo.texture);
  if (fbo.fbo) gl.deleteFramebuffer(fbo.fbo);
}

function destroyDoubleFBO(gl, pair) {
  if (!pair) return;
  destroyFBO(gl, pair.read);
  destroyFBO(gl, pair.write);
}

function destroyFBOList(gl, list) {
  if (!list) return;
  for (var i = 0; i < list.length; i++) destroyFBO(gl, list[i]);
  list.length = 0;
}
