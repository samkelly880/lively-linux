import { useRef, useState } from 'react';
import './App.css';
import { catalog, resolveSelection } from './catalog';
import { Gallery } from './gallery/Gallery';
import { Preview } from './preview/Preview';
import { PropertiesRail } from './properties/PropertiesRail';
import {
  hasInteractiveProperties,
  interactiveDefaults,
  interactiveEntries,
  mergePropertyValues,
} from './properties/schema';
import { postLivelyProperty } from './runtime/host';
import { readProperties, readSelected, writeProperties, writeSelected } from './storage';

function initialSelectedId(): string {
  return resolveSelection(catalog, readSelected());
}

export default function App() {
  const [selectedId, setSelectedId] = useState(initialSelectedId);
  const [values, setValues] = useState(() => {
    const id = initialSelectedId();
    const pack = catalog.find((item) => item.id === id);
    return mergePropertyValues(pack?.properties ?? {}, readProperties(id));
  });
  const iframeRef = useRef<HTMLIFrameElement | null>(null);
  const selected = catalog.find((pack) => pack.id === selectedId);
  const propertiesOpen = hasInteractiveProperties(selected?.properties);

  function handleSelect(id: string) {
    const nextPack = catalog.find((pack) => pack.id === id);
    setSelectedId(id);
    writeSelected(id);
    setValues(mergePropertyValues(nextPack?.properties ?? {}, readProperties(id)));
  }

  function handleChange(name: string, value: unknown) {
    setValues((prev) => {
      const next = { ...prev, [name]: value };
      if (selected) writeProperties(selected.id, next);
      return next;
    });
    const frame = iframeRef.current;
    if (frame) postLivelyProperty(frame, name, value);
  }

  function handleRestore() {
    if (!selected) return;
    const next = interactiveDefaults(selected.properties);
    setValues(next);
    writeProperties(selected.id, next);
    const frame = iframeRef.current;
    if (!frame) return;
    for (const entry of interactiveEntries(selected.properties)) {
      postLivelyProperty(frame, entry.name, next[entry.name]);
    }
  }

  return (
    <div className={propertiesOpen ? 'shell shell--properties' : 'shell'}>
      <Gallery packs={catalog} selectedId={selectedId} onSelect={handleSelect} />
      <Preview pack={selected} values={values} iframeRef={iframeRef} />
      <PropertiesRail
        pack={selected}
        values={values}
        onChange={handleChange}
        onRestore={handleRestore}
      />
    </div>
  );
}
