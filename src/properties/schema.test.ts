import { describe, expect, it } from 'vitest';
import {
  hasInteractiveProperties,
  interactiveDefaults,
  interactiveEntries,
  labelEntries,
  mergePropertyValues,
  railEntries,
} from './schema';
import type { LivelyPropertiesSchema } from '../types';

const fixture: LivelyPropertiesSchema = {
  heading: { type: 'label', text: 'Motion' },
  speed: { type: 'slider', text: 'Speed', value: 1, min: 0.2, max: 2, step: 0.1, help: 'How fast' },
  accent: { type: 'color', text: 'Accent', value: '#4ea1ff' },
  palette: { type: 'dropdown', text: 'Palette', value: 1, items: ['Midnight', 'Ember', 'Ice'] },
  bloom: { type: 'checkbox', text: 'Bloom', value: true },
  reset: { type: 'button', text: 'Reset', value: true },
  notes: { type: 'textbox', value: 'hello' },
  folder: { type: 'folderDropdown', value: 'tex/' },
};

describe('interactiveEntries', () => {
  it('classifies slider, color, dropdown, and checkbox in JSON key order', () => {
    expect(interactiveEntries(fixture).map((entry) => [entry.name, entry.type])).toEqual([
      ['speed', 'slider'],
      ['accent', 'color'],
      ['palette', 'dropdown'],
      ['bloom', 'checkbox'],
    ]);
  });

  it('is case-insensitive on type', () => {
    const entries = interactiveEntries({
      a: { type: 'SLIDER', value: 4, min: 0, max: 10 },
      b: { type: 'Color', value: '#abcdef' },
      c: { type: 'DropDown', value: 0, items: ['x'] },
      d: { type: 'CHECKBOX', value: 0 },
    });
    expect(entries.map((entry) => entry.type)).toEqual(['slider', 'color', 'dropdown', 'checkbox']);
    expect(entries[3]?.value).toBe(false);
  });

  it('skips malformed interactive entries and unknown types', () => {
    expect(
      interactiveEntries({
        noValue: { type: 'slider', min: 0, max: 1 },
        badColor: { type: 'color', value: '#fff' },
        alpha: { type: 'color', value: '#11223344' },
        emptyItems: { type: 'dropdown', value: 0, items: [] },
        mixedItems: { type: 'dropdown', value: 0, items: ['ok', 1] as unknown as string[] },
        noItems: { type: 'dropdown', value: 0 },
        badCheck: { type: 'checkbox', value: 'yes' },
        button: { type: 'button', value: true },
        folder: { type: 'folderDropdown', value: 'tex/' },
        textbox: { type: 'textbox', value: 'x' },
        file: { type: 'fileDropdown', value: 'a.png' },
        mystery: { type: 'knob', value: 1 },
        notObject: 'nope' as unknown as { type: string },
      }),
    ).toEqual([]);
  });

  it('uses missing min/max/step defaults and rejects non-finite slider values', () => {
    const [slider] = interactiveEntries({ speed: { type: 'slider', value: '1.5' } });
    expect(slider).toMatchObject({ type: 'slider', value: 1.5, min: 0, max: 100, step: 1 });
    const [stepFix] = interactiveEntries({
      speed: { type: 'slider', value: 2, min: 0, max: 10, step: 0 },
    });
    expect(stepFix).toMatchObject({ step: 1, value: 2 });
    expect(interactiveEntries({ speed: { type: 'slider', value: Number.NaN } })).toEqual([]);
    expect(interactiveEntries({ speed: { type: 'slider', value: Infinity } })).toEqual([]);
  });

  it('clamps slider defaults and maps out-of-range dropdown defaults to 0', () => {
    const [high] = interactiveEntries({ speed: { type: 'slider', value: 9, min: 0.2, max: 2 } });
    expect(high?.value).toBe(2);
    const [low] = interactiveEntries({ speed: { type: 'slider', value: 0, min: 0.2, max: 2 } });
    expect(low?.value).toBe(0.2);
    const [palette] = interactiveEntries({
      palette: { type: 'dropdown', value: 99, items: ['a', 'b'] },
    });
    expect(palette).toMatchObject({ type: 'dropdown', value: 0 });
    const [missing] = interactiveEntries({
      palette: { type: 'dropdown', items: ['a', 'b'] },
    });
    expect(missing?.value).toBe(0);
  });

  it('keeps 0 and false as real defaults', () => {
    const values = interactiveDefaults({
      speed: { type: 'slider', value: 0, min: 0, max: 10 },
      bloom: { type: 'checkbox', value: false },
      palette: { type: 'dropdown', value: 0, items: ['a'] },
    });
    expect(values).toEqual({ speed: 0, bloom: false, palette: 0 });
  });
});

describe('labels vs interactive', () => {
  it('does not treat labels as interactive properties', () => {
    const labelsOnly: LivelyPropertiesSchema = {
      heading: { type: 'label', text: 'Looks' },
      other: { type: 'LABEL', value: 'Also' },
    };
    expect(hasInteractiveProperties(labelsOnly)).toBe(false);
    expect(labelEntries(labelsOnly).map((entry) => entry.text)).toEqual(['Looks', 'Also']);
    expect(interactiveDefaults(labelsOnly)).toEqual({});
  });

  it('falls back from missing text to the JSON key for labels and controls', () => {
    expect(labelEntries({ heading: { type: 'label' } })[0]?.text).toBe('heading');
    expect(interactiveEntries({ speed: { type: 'slider', value: 1 } })[0]?.text).toBe('speed');
  });

  it('interleaves labels with interactive controls in JSON key order', () => {
    expect(railEntries(fixture).map((entry) => entry.name)).toEqual([
      'heading',
      'speed',
      'accent',
      'palette',
      'bloom',
    ]);
  });
});

describe('mergePropertyValues', () => {
  const schema: LivelyPropertiesSchema = {
    heading: { type: 'label', text: 'Motion' },
    speed: { type: 'slider', text: 'Speed', value: 1, min: 0.2, max: 2, step: 0.1 },
    accent: { type: 'color', value: '#4ea1ff' },
    palette: { type: 'dropdown', value: 0, items: ['Midnight', 'Ember'] },
    bloom: { type: 'checkbox', value: true },
    folder: { type: 'folderDropdown', value: 'tex/' },
  };

  it('starts from interactive defaults and ignores labels and non-interactive keys', () => {
    expect(mergePropertyValues(schema, null)).toEqual({
      speed: 1,
      accent: '#4ea1ff',
      palette: 0,
      bloom: true,
    });
    expect(mergePropertyValues(schema, { heading: 'nope', folder: 'other/', reset: true })).toEqual({
      speed: 1,
      accent: '#4ea1ff',
      palette: 0,
      bloom: true,
    });
  });

  it('overlays type-checked stored keys and keeps 0/false', () => {
    expect(
      mergePropertyValues(schema, {
        speed: 0.2,
        accent: '#000000',
        palette: 1,
        bloom: false,
      }),
    ).toEqual({
      speed: 0.2,
      accent: '#000000',
      palette: 1,
      bloom: false,
    });
  });

  it('accepts numeric strings for slider and dropdown, clamps sliders, and rejects bad hex', () => {
    expect(
      mergePropertyValues(schema, {
        speed: '1.6',
        palette: '1',
        accent: '#fff',
        bloom: 0,
      }),
    ).toEqual({
      speed: 1.6,
      accent: '#4ea1ff',
      palette: 1,
      bloom: true,
    });
    expect(mergePropertyValues(schema, { speed: 9 })).toMatchObject({ speed: 2 });
    expect(mergePropertyValues(schema, { speed: 0 })).toMatchObject({ speed: 0.2 });
    expect(mergePropertyValues(schema, { palette: 99 })).toMatchObject({ palette: 0 });
    expect(mergePropertyValues(schema, { palette: 1.5 })).toMatchObject({ palette: 0 });
    expect(mergePropertyValues(schema, { accent: '#11223344' })).toMatchObject({ accent: '#4ea1ff' });
  });

  it('normalizes uppercase hex for schema defaults and stored overlays', () => {
    expect(interactiveDefaults({ accent: { type: 'color', value: '#4EA1FF' } })).toEqual({
      accent: '#4ea1ff',
    });
    expect(mergePropertyValues(schema, { accent: '#AABBCC' })).toMatchObject({ accent: '#aabbcc' });
  });

  it('drops removed keys and uses defaults when stored is not a plain object', () => {
    const defaults = interactiveDefaults(schema);
    expect(mergePropertyValues(schema, { gone: 1, speed: 1.2 })).toEqual({
      ...defaults,
      speed: 1.2,
    });
    expect(mergePropertyValues(schema, ['speed'])).toEqual(defaults);
    expect(mergePropertyValues(schema, null)).toEqual(defaults);
    expect(mergePropertyValues(schema, 4)).toEqual(defaults);
  });

  it('does not pick up inherited enumerable keys', () => {
    const proto = { speed: 1.9, bloom: false };
    const stored = Object.create(proto) as Record<string, unknown>;
    stored.accent = '#111111';
    expect(mergePropertyValues(schema, stored)).toEqual({
      speed: 1,
      accent: '#111111',
      palette: 0,
      bloom: true,
    });
  });
});
