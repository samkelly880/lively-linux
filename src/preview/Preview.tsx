import type { WallpaperPack } from '../types';

interface PreviewProps {
  pack: WallpaperPack | undefined;
}

export function Preview({ pack }: PreviewProps) {
  return (
    <section className="preview" aria-label="Desktop preview">
      {pack ? (
        <iframe
          key={pack.id}
          title={pack.title}
          src={pack.entryUrl}
          sandbox="allow-scripts"
        />
      ) : null}
    </section>
  );
}
