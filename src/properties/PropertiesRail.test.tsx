import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { PropertiesRail } from './PropertiesRail';
import { interactiveDefaults } from './schema';
import type { LivelyPropertiesSchema, WallpaperPack } from '../types';
import { useState } from 'react';

const schema: LivelyPropertiesSchema = {
  heading: { type: 'label', text: 'Looks' },
  speed: {
    type: 'slider',
    text: 'Speed',
    value: 1,
    min: 0.2,
    max: 2,
    step: 0.1,
    help: 'Animation speed',
  },
  accent: { type: 'color', text: 'Accent', value: '#4ea1ff' },
  palette: { type: 'dropdown', text: 'Palette', value: 0, items: ['Midnight', 'Ember'] },
  bloom: { type: 'checkbox', text: 'Bloom', value: true },
  reset: { type: 'button', text: 'Reset', value: true },
};

function packWith(properties: LivelyPropertiesSchema): WallpaperPack {
  return {
    id: 'fixture',
    title: 'Fixture',
    badge: 'web',
    entryUrl: '/wallpapers/fixture/index.html',
    thumbnailUrl: null,
    audioEnabled: false,
    properties,
  };
}

function Harness({
  pack,
  onChange,
  onRestore,
}: {
  pack: WallpaperPack;
  onChange?: (name: string, value: unknown) => void;
  onRestore?: () => void;
}) {
  const [values, setValues] = useState(() => interactiveDefaults(pack.properties));
  return (
    <PropertiesRail
      pack={pack}
      values={values}
      onChange={(name, value) => {
        setValues((prev) => ({ ...prev, [name]: value }));
        onChange?.(name, value);
      }}
      onRestore={() => {
        setValues(interactiveDefaults(pack.properties));
        onRestore?.();
      }}
    />
  );
}

describe('PropertiesRail', () => {
  it('renders labelled slider, color, dropdown, checkbox, and label, and omits button', () => {
    render(
      <PropertiesRail
        pack={packWith(schema)}
        values={interactiveDefaults(schema)}
        onChange={() => {}}
        onRestore={() => {}}
      />,
    );
    expect(screen.getByRole('heading', { level: 2, name: 'Properties' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 3, name: 'Looks' })).toBeInTheDocument();
    expect(screen.getByLabelText('Speed')).toHaveAttribute('type', 'range');
    expect(screen.getByLabelText('Accent')).toHaveAttribute('type', 'color');
    expect(screen.getByLabelText('Palette')).toHaveDisplayValue('Midnight');
    expect(screen.getByLabelText('Bloom')).toHaveAttribute('type', 'checkbox');
    expect(screen.queryByRole('button', { name: 'Reset' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Restore defaults' })).toHaveAttribute('type', 'button');
  });

  it('coerces native input strings to typed onChange values', () => {
    const onChange = vi.fn();
    render(
      <PropertiesRail
        pack={packWith(schema)}
        values={interactiveDefaults(schema)}
        onChange={onChange}
        onRestore={() => {}}
      />,
    );
    fireEvent.change(screen.getByLabelText('Speed'), { target: { value: '1.5' } });
    expect(onChange).toHaveBeenCalledWith('speed', 1.5);
    fireEvent.change(screen.getByLabelText('Palette'), { target: { value: '1' } });
    expect(onChange).toHaveBeenCalledWith('palette', 1);
    fireEvent.click(screen.getByLabelText('Bloom'));
    expect(onChange).toHaveBeenCalledWith('bloom', false);
    fireEvent.change(screen.getByLabelText('Accent'), { target: { value: '#112233' } });
    expect(onChange).toHaveBeenCalledWith('accent', '#112233');
  });

  it('lowercases hex for the colour input', () => {
    render(
      <PropertiesRail
        pack={packWith(schema)}
        values={{ ...interactiveDefaults(schema), accent: '#4EA1FF' }}
        onChange={() => {}}
        onRestore={() => {}}
      />,
    );
    expect(screen.getByLabelText('Accent')).toHaveValue('#4ea1ff');
  });

  it('puts help on title and restores controlled DOM values', () => {
    const onRestore = vi.fn();
    render(<Harness pack={packWith(schema)} onRestore={onRestore} />);
    const speed = screen.getByLabelText('Speed');
    expect(speed).toHaveAttribute('title', 'Animation speed');
    fireEvent.change(speed, { target: { value: '1.5' } });
    expect(speed).toHaveValue('1.5');
    fireEvent.click(screen.getByLabelText('Bloom'));
    expect(screen.getByLabelText('Bloom')).not.toBeChecked();
    fireEvent.click(screen.getByRole('button', { name: 'Restore defaults' }));
    expect(onRestore).toHaveBeenCalled();
    expect(screen.getByLabelText('Speed')).toHaveValue('1');
    expect(screen.getByLabelText('Bloom')).toBeChecked();
  });

  it('collapses empty and label-only schemas with no chrome or restore', () => {
    const { rerender } = render(
      <PropertiesRail pack={packWith({})} values={{}} onChange={() => {}} onRestore={() => {}} />,
    );
    const collapsed = document.querySelector('[data-region="properties"]');
    expect(collapsed).toHaveAttribute('aria-hidden', 'true');
    expect(screen.queryByRole('heading', { name: 'Properties' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Restore defaults' })).not.toBeInTheDocument();
    expect(collapsed?.querySelectorAll('input, select, button, a')).toHaveLength(0);

    rerender(
      <PropertiesRail
        pack={packWith({ heading: { type: 'label', text: 'Only' } })}
        values={{}}
        onChange={() => {}}
        onRestore={() => {}}
      />,
    );
    expect(screen.queryByRole('heading', { name: 'Properties' })).not.toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Only' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Restore defaults' })).not.toBeInTheDocument();
  });
});
