import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import { describe, expect, it } from 'vitest';

const packDir = path.join(
  path.dirname(fileURLToPath(import.meta.url)),
  '..',
  'public',
  'wallpapers',
  'fluid',
);

function loadControls() {
  const ctx: Record<string, unknown> = {};
  vm.runInNewContext(readFileSync(path.join(packDir, 'fluid-controls.js'), 'utf8'), ctx);
  return ctx as {
    applyFluidProperty: (
      config: Record<string, unknown>,
      name: string,
      val: unknown,
      supportLinearFiltering?: boolean,
    ) => Record<string, unknown>;
    shouldPauseFluid: (state: string) => boolean;
    createFluidSimState: () => { hasSplat: boolean };
    noteFluidSplat: (state: { hasSplat: boolean }) => { hasSplat: boolean };
    shouldStepFluid: (state: { hasSplat: boolean } | null) => boolean;
    createFluidPointer: () => {
      armed: boolean;
      down: boolean;
      moved: boolean;
      texcoordX: number;
      texcoordY: number;
      deltaX: number;
      deltaY: number;
      color: { r: number; g: number; b: number };
    };
    armFluidPointer: (
      pointer: object,
      x: number,
      y: number,
      color?: { r: number; g: number; b: number },
    ) => boolean;
    moveFluidPointer: (
      pointer: object,
      x: number,
      y: number,
      correctDeltaX: (n: number) => number,
      correctDeltaY: (n: number) => number,
    ) => boolean;
    disarmFluidPointer: (pointer: object) => object;
    destroyFBO: (gl: object, fbo: object | null) => void;
    destroyDoubleFBO: (gl: object, pair: object | null) => void;
    destroyFBOList: (gl: object, list: object[] | null) => void;
  };
}

const identity = (n: number) => n;

describe('fluid-controls.js', () => {
  it('maps default speed and colour intensity to Pavel defaults', () => {
    const { applyFluidProperty } = loadControls();
    const config: Record<string, unknown> = {};
    applyFluidProperty(config, 'speed', 1);
    applyFluidProperty(config, 'colorIntensity', 0.8);
    expect(config.speed).toBe(1);
    expect(config.SPLAT_FORCE).toBe(6000);
    expect(config.COLOR_UPDATE_SPEED).toBe(10);
    expect(config.VELOCITY_DISSIPATION).toBe(0.2);
    expect(config.colorIntensity).toBe(0.8);
    expect(config.splatRgbScale).toBeCloseTo(0.15);
    expect(config.BLOOM_INTENSITY).toBe(0.8);
  });

  it('scales splat force, hue cycle, and dissipation with speed', () => {
    const { applyFluidProperty } = loadControls();
    const config: Record<string, unknown> = {};
    applyFluidProperty(config, 'speed', 2);
    expect(config.SPLAT_FORCE).toBe(12000);
    expect(config.COLOR_UPDATE_SPEED).toBe(20);
    expect(config.VELOCITY_DISSIPATION).toBe(0.1);
    applyFluidProperty(config, 'speed', 0.2);
    expect(config.SPLAT_FORCE).toBeCloseTo(1200);
    expect(config.COLOR_UPDATE_SPEED).toBeCloseTo(2);
    expect(config.VELOCITY_DISSIPATION).toBe(1);
  });

  it('clamps speed and colour intensity to the JSON min/max', () => {
    const { applyFluidProperty } = loadControls();
    const config: Record<string, unknown> = {};
    applyFluidProperty(config, 'speed', 9);
    expect(config.speed).toBe(2);
    applyFluidProperty(config, 'speed', 0);
    expect(config.speed).toBe(0.2);
    applyFluidProperty(config, 'colorIntensity', -1);
    expect(config.colorIntensity).toBe(0);
    expect(config.splatRgbScale).toBe(0);
    expect(config.BLOOM_INTENSITY).toBe(0);
    applyFluidProperty(config, 'colorIntensity', 2);
    expect(config.colorIntensity).toBe(1);
    expect(config.splatRgbScale).toBeCloseTo(0.15 * (1 / 0.8));
    expect(config.BLOOM_INTENSITY).toBe(1);
  });

  it('ignores unknown property names', () => {
    const { applyFluidProperty } = loadControls();
    const config: Record<string, unknown> = { SPLAT_FORCE: 6000 };
    applyFluidProperty(config, 'quality', 4);
    expect(config).toEqual({ SPLAT_FORCE: 6000 });
  });

  it('maps bloom to config.BLOOM from true/false and 1', () => {
    const { applyFluidProperty } = loadControls();
    const config: Record<string, unknown> = { BLOOM: true };
    applyFluidProperty(config, 'bloom', false);
    expect(config.BLOOM).toBe(false);
    applyFluidProperty(config, 'bloom', true);
    expect(config.BLOOM).toBe(true);
    applyFluidProperty(config, 'bloom', 1);
    expect(config.BLOOM).toBe(true);
    applyFluidProperty(config, 'bloom', 0);
    expect(config.BLOOM).toBe(false);
  });

  it('keeps bloom off when linear filtering is unsupported', () => {
    const { applyFluidProperty } = loadControls();
    const config: Record<string, unknown> = { BLOOM: false };
    applyFluidProperty(config, 'bloom', true, false);
    expect(config.BLOOM).toBe(false);
    applyFluidProperty(config, 'bloom', 1, false);
    expect(config.BLOOM).toBe(false);
    applyFluidProperty(config, 'bloom', true, true);
    expect(config.BLOOM).toBe(true);
    applyFluidProperty(config, 'bloom', true);
    expect(config.BLOOM).toBe(true);
  });

  it('pauses when the document is not visible', () => {
    const { shouldPauseFluid } = loadControls();
    expect(shouldPauseFluid('visible')).toBe(false);
    expect(shouldPauseFluid('hidden')).toBe(true);
    expect(shouldPauseFluid('prerender')).toBe(true);
  });

  it('skips the solver until the first splat', () => {
    const { createFluidSimState, noteFluidSplat, shouldStepFluid } = loadControls();
    const state = createFluidSimState();
    expect(shouldStepFluid(state)).toBe(false);
    noteFluidSplat(state);
    expect(shouldStepFluid(state)).toBe(true);
    expect(shouldStepFluid(null)).toBe(false);
  });

  it('arms on the first move and splats on the second', () => {
    const { createFluidPointer, moveFluidPointer, disarmFluidPointer } = loadControls();
    const pointer = createFluidPointer();
    expect(moveFluidPointer(pointer, 0.2, 0.3, identity, identity)).toBe(false);
    expect(pointer.armed).toBe(true);
    expect(pointer.moved).toBe(false);
    expect(pointer.texcoordX).toBe(0.2);
    expect(pointer.texcoordY).toBe(0.3);
    expect(moveFluidPointer(pointer, 0.4, 0.5, identity, identity)).toBe(true);
    expect(pointer.moved).toBe(true);
    expect(pointer.deltaX).toBeCloseTo(0.2);
    expect(pointer.deltaY).toBeCloseTo(0.2);
    disarmFluidPointer(pointer);
    expect(pointer.armed).toBe(false);
    expect(moveFluidPointer(pointer, 0.1, 0.1, identity, identity)).toBe(false);
    expect(pointer.moved).toBe(false);
  });

  it('keeps a pending splat after the pointer leaves', () => {
    const { createFluidPointer, moveFluidPointer, disarmFluidPointer } = loadControls();
    const pointer = createFluidPointer();
    moveFluidPointer(pointer, 0.2, 0.3, identity, identity);
    expect(moveFluidPointer(pointer, 0.4, 0.5, identity, identity)).toBe(true);
    disarmFluidPointer(pointer);
    expect(pointer.armed).toBe(false);
    expect(pointer.down).toBe(false);
    expect(pointer.moved).toBe(true);
    expect(pointer.deltaX).toBeCloseTo(0.2);
    expect(pointer.deltaY).toBeCloseTo(0.2);
  });

  it('deletes textures and framebuffers when sim targets are destroyed', () => {
    const { destroyFBO, destroyDoubleFBO, destroyFBOList } = loadControls();
    const deletedTextures: unknown[] = [];
    const deletedFramebuffers: unknown[] = [];
    const gl = {
      deleteTexture: (texture: unknown) => deletedTextures.push(texture),
      deleteFramebuffer: (fbo: unknown) => deletedFramebuffers.push(fbo),
    };
    const a = { texture: 'tex-a', fbo: 'fbo-a' };
    const b = { texture: 'tex-b', fbo: 'fbo-b' };
    const c = { texture: 'tex-c', fbo: 'fbo-c' };

    destroyFBO(gl, a);
    expect(deletedTextures).toEqual(['tex-a']);
    expect(deletedFramebuffers).toEqual(['fbo-a']);

    destroyDoubleFBO(gl, { read: b, write: c });
    expect(deletedTextures).toEqual(['tex-a', 'tex-b', 'tex-c']);
    expect(deletedFramebuffers).toEqual(['fbo-a', 'fbo-b', 'fbo-c']);

    const list = [
      { texture: 'tex-d', fbo: 'fbo-d' },
      { texture: 'tex-e', fbo: 'fbo-e' },
    ];
    destroyFBOList(gl, list);
    expect(list).toEqual([]);
    expect(deletedTextures).toEqual(['tex-a', 'tex-b', 'tex-c', 'tex-d', 'tex-e']);
    expect(deletedFramebuffers).toEqual(['fbo-a', 'fbo-b', 'fbo-c', 'fbo-d', 'fbo-e']);
  });
});

describe('fluid pack on disk', () => {
  it('ships LivelyInfo, LivelyProperties, MIT license, and classic scripts', () => {
    const info = JSON.parse(readFileSync(path.join(packDir, 'LivelyInfo.json'), 'utf8'));
    expect(info.Title).toBe('Fluid');
    expect(info.FileName).toBe('index.html');
    expect(info.Type).toBe('web');
    expect(info.Badge).toBe('web');
    expect(info.Thumbnail).toBe('thumbnail.svg');
    expect(info.License).toBe('MIT');
    expect(info.Author).toMatch(/Pavel Dobryakov/);

    const props = JSON.parse(readFileSync(path.join(packDir, 'LivelyProperties.json'), 'utf8'));
    expect(props.speed).toMatchObject({
      type: 'slider',
      text: 'Speed',
      value: 1,
      min: 0.2,
      max: 2,
      step: 0.1,
    });
    expect(props.colorIntensity).toMatchObject({
      type: 'slider',
      text: 'Colour intensity',
      value: 0.8,
      min: 0,
      max: 1,
      step: 0.05,
    });
    expect(props.bloom).toMatchObject({
      type: 'checkbox',
      text: 'Bloom',
      value: true,
    });

    const license = readFileSync(path.join(packDir, 'LICENSE'), 'utf8');
    expect(license).toContain('MIT License');
    expect(license).toContain('Copyright (c) 2017 Pavel Dobryakov');

    const html = readFileSync(path.join(packDir, 'index.html'), 'utf8');
    expect(html).toContain('src="./fluid-controls.js"');
    expect(html).toContain('src="./main.js"');
    expect(html.indexOf('fluid-controls.js')).toBeLessThan(html.indexOf('main.js'));
    expect(html).not.toMatch(/type=["']module["']/);

    const mainJs = readFileSync(path.join(packDir, 'main.js'), 'utf8');
    expect(mainJs).not.toMatch(/Number\s*\(\s*val\s*\)/);
    expect(mainJs).toMatch(/applyFluidProperty\(config,\s*name,\s*val,\s*!!ext\.supportLinearFiltering\)/);
    expect(mainJs).toMatch(/if\s*\(\s*name\s*===\s*['"]bloom['"]\s*\)\s*updateKeywords\s*\(\s*\)/);
    const js = [
      readFileSync(path.join(packDir, 'fluid-controls.js'), 'utf8'),
      mainJs,
      html,
    ].join('\n');
    expect(js).not.toContain('dat.GUI');
    expect(js).not.toContain('ga(');
    expect(js).not.toContain('multipleSplats(parseInt');
    expect(js).not.toContain('google-analytics');
    expect(js).not.toContain('UA-105392568');
    expect(js).not.toContain('new Image()');
    expect(js).not.toContain('setPointerCapture');
    expect(js).not.toContain('sunraysMaskShader');
    expect(js).not.toContain('checkerboardShader');
    expect(js).not.toContain('blurProgram');
    expect(js).not.toContain('#ifdef SUNRAYS');
    expect(mainJs).toContain('destroyFBO(gl, target)');
    expect(mainJs).toContain('destroyFBO(gl, target.write)');
    expect(mainJs).toContain('destroyFBO(gl, divergence)');
    expect(mainJs).toContain('destroyFBO(gl, curl)');
    expect(mainJs).toContain('destroyDoubleFBO(gl, pressure)');
    expect(mainJs).toContain('destroyFBO(gl, bloom)');
    expect(mainJs).toContain('destroyFBOList(gl, bloomFramebuffers)');
  });
});
