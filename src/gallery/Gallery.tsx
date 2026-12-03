import type { WallpaperPack } from '../types';

interface GalleryProps {
  packs: readonly WallpaperPack[];
  selectedId: string;
  onSelect: (id: string) => void;
}

export function Gallery({ packs, selectedId, onSelect }: GalleryProps) {
  return (
    <nav className="gallery" aria-label="Library">
      <h1>Library</h1>
      <ul className="tile-list">
        {packs.map((pack) => {
          const selected = pack.id === selectedId;
          return (
            <li key={pack.id}>
              <button
                type="button"
                className="tile"
                aria-pressed={selected}
                onClick={() => onSelect(pack.id)}
              >
                {pack.thumbnailUrl ? (
                  <img className="tile-thumb" src={pack.thumbnailUrl} alt="" />
                ) : (
                  <div className={`tile-thumb fallback ${pack.badge}`}>{pack.title}</div>
                )}
                <span className="tile-meta">
                  <span className="tile-title">{pack.title}</span>
                  <span className="tile-badge">{pack.badge}</span>
                </span>
              </button>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
