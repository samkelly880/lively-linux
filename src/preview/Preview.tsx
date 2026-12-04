import { useLayoutEffect, useRef } from 'react';
import {
  bootLivelyProperties,
  valuesFromSchema,
  waitForWallpaperReady,
} from '../runtime/host';
import type { WallpaperPack } from '../types';

interface PreviewProps {
  pack: WallpaperPack | undefined;
}

export function Preview({ pack }: PreviewProps) {
  const iframeRef = useRef<HTMLIFrameElement>(null);
  const startTimeoutRef = useRef<(() => void) | null>(null);

  useLayoutEffect(() => {
    if (!pack) return;
    const frame = iframeRef.current;
    if (!frame) return;

    const abort = new AbortController();
    const values = valuesFromSchema(pack.properties);
    let booted = false;
    let delay: ReturnType<typeof setTimeout> | undefined;

    const { promise, startTimeout } = waitForWallpaperReady({
      contentWindow: frame.contentWindow,
      signal: abort.signal,
    });
    startTimeoutRef.current = startTimeout;
    if (frame.dataset.livelyLoaded === '1') startTimeout();

    void promise.then((status) => {
      if (abort.signal.aborted) return;
      if (status !== 'ready' && status !== 'timeout') return;
      if (booted) return;
      booted = true;
      bootLivelyProperties(frame, values);
      delay = setTimeout(() => {
        if (abort.signal.aborted) return;
        if (frame.contentWindow) bootLivelyProperties(frame, values);
      }, 50);
    });

    return () => {
      abort.abort();
      startTimeoutRef.current = null;
      if (delay !== undefined) clearTimeout(delay);
    };
  }, [pack]);

  return (
    <section className="preview" aria-label="Desktop preview">
      {pack ? (
        <iframe
          key={pack.id}
          ref={iframeRef}
          title={pack.title}
          src={pack.entryUrl}
          sandbox="allow-scripts"
          onLoad={(event) => {
            event.currentTarget.dataset.livelyLoaded = '1';
            startTimeoutRef.current?.();
          }}
        />
      ) : null}
    </section>
  );
}
