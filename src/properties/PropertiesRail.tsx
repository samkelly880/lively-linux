import type { WallpaperPack } from '../types';
import {
  clampSliderValue,
  finiteNumber,
  hasInteractiveProperties,
  isColorHex,
  propertyControlId,
  railEntries,
  type InteractiveControl,
  type RailEntry,
} from './schema';

export interface PropertiesRailProps {
  pack: WallpaperPack | undefined;
  values: Record<string, unknown>;
  onChange: (name: string, value: unknown) => void;
  onRestore: () => void;
}

function currentValue(entry: InteractiveControl, values: Record<string, unknown>): unknown {
  if (Object.prototype.hasOwnProperty.call(values, entry.name)) return values[entry.name];
  return entry.value;
}

function PropertyWidget({
  packId,
  entry,
  values,
  onChange,
}: {
  packId: string;
  entry: RailEntry;
  values: Record<string, unknown>;
  onChange: (name: string, value: unknown) => void;
}) {
  if (entry.type === 'label') {
    return <h3 className="property-heading">{entry.text}</h3>;
  }

  const id = propertyControlId(packId, entry.name);
  const help = entry.help;

  if (entry.type === 'slider') {
    const raw = finiteNumber(currentValue(entry, values));
    const value = clampSliderValue(raw ?? entry.value, entry.min, entry.max);
    return (
      <div className="property-control">
        <label htmlFor={id}>{entry.text}</label>
        <div className="property-slider">
          <input
            id={id}
            type="range"
            min={entry.min}
            max={entry.max}
            step={entry.step}
            value={value}
            title={help}
            onChange={(event) => {
              const next = finiteNumber(event.target.value);
              if (next === null) return;
              onChange(entry.name, clampSliderValue(next, entry.min, entry.max));
            }}
          />
          <output htmlFor={id}>{value}</output>
        </div>
      </div>
    );
  }

  if (entry.type === 'color') {
    const raw = currentValue(entry, values);
    const value = typeof raw === 'string' && isColorHex(raw) ? raw.toLowerCase() : entry.value;
    return (
      <div className="property-control">
        <label htmlFor={id}>{entry.text}</label>
        <input
          id={id}
          type="color"
          value={value}
          title={help}
          onChange={(event) => {
            if (isColorHex(event.target.value)) onChange(entry.name, event.target.value);
          }}
        />
      </div>
    );
  }

  if (entry.type === 'dropdown') {
    const raw = finiteNumber(currentValue(entry, values));
    const value =
      raw !== null && Number.isInteger(raw) && raw >= 0 && raw < entry.items.length ? raw : entry.value;
    return (
      <div className="property-control">
        <label htmlFor={id}>{entry.text}</label>
        <select
          id={id}
          value={value}
          title={help}
          onChange={(event) => {
            const next = finiteNumber(event.target.value);
            if (next === null || !Number.isInteger(next)) return;
            onChange(entry.name, next);
          }}
        >
          {entry.items.map((item, index) => (
            <option key={`${index}-${item}`} value={index}>
              {item}
            </option>
          ))}
        </select>
      </div>
    );
  }

  const checked = currentValue(entry, values) === true;
  return (
    <div className="property-control property-control--checkbox">
      <label htmlFor={id}>
        <input
          id={id}
          type="checkbox"
          checked={checked}
          title={help}
          onChange={(event) => {
            onChange(entry.name, event.target.checked);
          }}
        />
        {entry.text}
      </label>
    </div>
  );
}

export function PropertiesRail({ pack, values, onChange, onRestore }: PropertiesRailProps) {
  const schema = pack?.properties ?? {};
  if (!pack || !hasInteractiveProperties(schema)) {
    return <aside className="properties-rail" data-region="properties" aria-hidden="true" />;
  }

  return (
    <aside className="properties-rail" data-region="properties" aria-label="Properties">
      <h2>Properties</h2>
      {railEntries(schema).map((entry) => (
        <PropertyWidget
          key={entry.name}
          packId={pack.id}
          entry={entry}
          values={values}
          onChange={onChange}
        />
      ))}
      <button type="button" className="properties-restore" onClick={onRestore}>
        Restore defaults
      </button>
    </aside>
  );
}
