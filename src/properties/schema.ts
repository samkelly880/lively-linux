import type { LivelyPropertiesSchema, LivelyPropertyEntry } from '../types';

const COLOR_HEX = /^#[0-9a-fA-F]{6}$/;

export type InteractiveType = 'slider' | 'color' | 'dropdown' | 'checkbox';

export interface SliderControl {
  name: string;
  type: 'slider';
  text: string;
  help?: string;
  value: number;
  min: number;
  max: number;
  step: number;
}

export interface ColorControl {
  name: string;
  type: 'color';
  text: string;
  help?: string;
  value: string;
}

export interface DropdownControl {
  name: string;
  type: 'dropdown';
  text: string;
  help?: string;
  value: number;
  items: string[];
}

export interface CheckboxControl {
  name: string;
  type: 'checkbox';
  text: string;
  help?: string;
  value: boolean;
}

export type InteractiveControl = SliderControl | ColorControl | DropdownControl | CheckboxControl;

export interface LabelControl {
  name: string;
  type: 'label';
  text: string;
}

export type RailEntry = InteractiveControl | LabelControl;

export function isPlainObject(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function entryType(entry: LivelyPropertyEntry): string {
  return typeof entry.type === 'string' ? entry.type.toLowerCase() : '';
}

function controlText(name: string, entry: LivelyPropertyEntry): string {
  return typeof entry.text === 'string' && entry.text.length > 0 ? entry.text : name;
}

function controlHelp(entry: LivelyPropertyEntry): string | undefined {
  return typeof entry.help === 'string' && entry.help.length > 0 ? entry.help : undefined;
}

export function finiteNumber(value: unknown): number | null {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value === 'string' && value.trim() !== '') {
    const parsed = Number(value);
    if (Number.isFinite(parsed)) return parsed;
  }
  return null;
}

function clamp(value: number, min: number, max: number): number {
  const lo = Math.min(min, max);
  const hi = Math.max(min, max);
  if (value < lo) return lo;
  if (value > hi) return hi;
  return value;
}

function sliderRange(entry: LivelyPropertyEntry): { min: number; max: number; step: number } {
  const min = finiteNumber(entry.min) ?? 0;
  const max = finiteNumber(entry.max) ?? 100;
  let step = finiteNumber(entry.step) ?? 1;
  if (step <= 0) step = 1;
  return { min, max, step };
}

function stringItems(value: unknown): string[] | null {
  if (!Array.isArray(value) || value.length === 0) return null;
  if (!value.every((item) => typeof item === 'string')) return null;
  return value;
}

function checkboxValue(value: unknown): boolean | null {
  if (value === true || value === 1) return true;
  if (value === false || value === 0) return false;
  return null;
}

function parseSlider(name: string, entry: LivelyPropertyEntry): SliderControl | null {
  const raw = finiteNumber(entry.value);
  if (raw === null) return null;
  const { min, max, step } = sliderRange(entry);
  return {
    name,
    type: 'slider',
    text: controlText(name, entry),
    help: controlHelp(entry),
    value: clamp(raw, min, max),
    min,
    max,
    step,
  };
}

function colorHex(value: string): string | null {
  if (!COLOR_HEX.test(value)) return null;
  return value.toLowerCase();
}

function parseColor(name: string, entry: LivelyPropertyEntry): ColorControl | null {
  if (typeof entry.value !== 'string') return null;
  const value = colorHex(entry.value);
  if (!value) return null;
  return {
    name,
    type: 'color',
    text: controlText(name, entry),
    help: controlHelp(entry),
    value,
  };
}

function parseDropdown(name: string, entry: LivelyPropertyEntry): DropdownControl | null {
  const items = stringItems(entry.items);
  if (!items) return null;
  const raw = finiteNumber(entry.value);
  const index = raw === null ? 0 : Math.trunc(raw);
  return {
    name,
    type: 'dropdown',
    text: controlText(name, entry),
    help: controlHelp(entry),
    value: index >= 0 && index < items.length ? index : 0,
    items,
  };
}

function parseCheckbox(name: string, entry: LivelyPropertyEntry): CheckboxControl | null {
  const value = checkboxValue(entry.value);
  if (value === null) return null;
  return {
    name,
    type: 'checkbox',
    text: controlText(name, entry),
    help: controlHelp(entry),
    value,
  };
}

function parseLabel(name: string, entry: LivelyPropertyEntry): LabelControl | null {
  const text =
    typeof entry.text === 'string' && entry.text.length > 0
      ? entry.text
      : typeof entry.value === 'string'
        ? entry.value
        : name;
  return { name, type: 'label', text };
}

function parseInteractive(name: string, entry: LivelyPropertyEntry): InteractiveControl | null {
  switch (entryType(entry)) {
    case 'slider':
      return parseSlider(name, entry);
    case 'color':
      return parseColor(name, entry);
    case 'dropdown':
      return parseDropdown(name, entry);
    case 'checkbox':
      return parseCheckbox(name, entry);
    default:
      return null;
  }
}

export function interactiveEntries(schema: LivelyPropertiesSchema): InteractiveControl[] {
  const entries: InteractiveControl[] = [];
  for (const name of Object.keys(schema)) {
    const entry = schema[name];
    if (!isPlainObject(entry)) continue;
    const parsed = parseInteractive(name, entry);
    if (parsed) entries.push(parsed);
  }
  return entries;
}

export function labelEntries(schema: LivelyPropertiesSchema): LabelControl[] {
  const entries: LabelControl[] = [];
  for (const name of Object.keys(schema)) {
    const entry = schema[name];
    if (!isPlainObject(entry)) continue;
    if (entryType(entry) !== 'label') continue;
    const parsed = parseLabel(name, entry);
    if (parsed) entries.push(parsed);
  }
  return entries;
}

export function railEntries(schema: LivelyPropertiesSchema): RailEntry[] {
  const entries: RailEntry[] = [];
  for (const name of Object.keys(schema)) {
    const entry = schema[name];
    if (!isPlainObject(entry)) continue;
    const type = entryType(entry);
    if (type === 'label') {
      const parsed = parseLabel(name, entry);
      if (parsed) entries.push(parsed);
      continue;
    }
    const parsed = parseInteractive(name, entry);
    if (parsed) entries.push(parsed);
  }
  return entries;
}

export function hasInteractiveProperties(schema: LivelyPropertiesSchema | undefined): boolean {
  if (!schema) return false;
  return interactiveEntries(schema).length > 0;
}

export function interactiveDefaults(schema: LivelyPropertiesSchema): Record<string, unknown> {
  const values: Record<string, unknown> = {};
  for (const entry of interactiveEntries(schema)) {
    values[entry.name] = entry.value;
  }
  return values;
}

function overlayValue(control: InteractiveControl, stored: unknown): unknown | undefined {
  if (control.type === 'slider') {
    const raw = finiteNumber(stored);
    if (raw === null) return undefined;
    return clamp(raw, control.min, control.max);
  }
  if (control.type === 'dropdown') {
    const raw = finiteNumber(stored);
    if (raw === null || !Number.isInteger(raw)) return undefined;
    if (raw >= 0 && raw < control.items.length) return raw;
    return undefined;
  }
  if (control.type === 'checkbox') {
    if (typeof stored === 'boolean') return stored;
    return undefined;
  }
  if (typeof stored === 'string') {
    const hex = colorHex(stored);
    if (hex) return hex;
  }
  return undefined;
}

export function mergePropertyValues(
  schema: LivelyPropertiesSchema,
  stored: unknown,
): Record<string, unknown> {
  const values = interactiveDefaults(schema);
  if (!isPlainObject(stored)) return values;
  const byName = new Map(interactiveEntries(schema).map((entry) => [entry.name, entry]));
  for (const name of Object.keys(stored)) {
    const control = byName.get(name);
    if (!control) continue;
    const next = overlayValue(control, stored[name]);
    if (next !== undefined) values[name] = next;
  }
  return values;
}

export function isColorHex(value: string): boolean {
  return COLOR_HEX.test(value);
}

export function clampSliderValue(value: number, min: number, max: number): number {
  return clamp(value, min, max);
}

export function propertyControlId(packId: string, name: string): string {
  const slug = name.replace(/[^A-Za-z0-9_:-]+/g, '-').replace(/^-+|-+$/g, '');
  const safe = slug.length > 0 ? slug : 'prop';
  const prefixed = /^[A-Za-z]/.test(safe) ? safe : `p-${safe}`;
  return `property-${packId}-${prefixed}`;
}
