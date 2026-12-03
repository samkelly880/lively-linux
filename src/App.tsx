import { useState } from 'react';
import './App.css';
import { catalog, resolveSelection } from './catalog';
import { Gallery } from './gallery/Gallery';
import { Preview } from './preview/Preview';
import { readSelected, writeSelected } from './storage';

export default function App() {
  const [selectedId, setSelectedId] = useState(() => resolveSelection(catalog, readSelected()));
  const selected = catalog.find((pack) => pack.id === selectedId);

  function handleSelect(id: string) {
    setSelectedId(id);
    writeSelected(id);
  }

  return (
    <div className="shell">
      <Gallery packs={catalog} selectedId={selectedId} onSelect={handleSelect} />
      <Preview pack={selected} />
      <aside className="properties-rail" data-region="properties" aria-hidden="true" />
    </div>
  );
}
