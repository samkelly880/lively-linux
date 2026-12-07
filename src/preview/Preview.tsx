import { useLayoutEffect, useRef, type RefObject } from 'react';
import {
  bootLivelyProperties,
  valuesFromSchema,
  waitForWallpaperReady,
} from '../runtime/host';
import type { WallpaperPack } from '../types';

interface PreviewProps {
  pack: WallpaperPack | undefined;
  values: Record<string, unknown>;
  iframeRef: RefObject<HTMLIFrameElement | null>;
}

export function Preview({ pack, values, iframeRef }: PreviewProps) {
  const startTimeoutRef = useRef<(() => void) | null>(null);
  const valuesRef = useRef(values);
  valuesRef.current = values;

  useLayoutEffect(() => {
    if (!pack) return;
    const frame = iframeRef.current;
    if (!frame) return;

    const abort = new AbortController();
    let booted = false;
    let delay: ReturnType<typeof setTimeout> | undefined;

    const boot = () => {
      bootLivelyProperties(frame, {
        ...valuesFromSchema(pack.properties),
        ...valuesRef.current,
      });
    };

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
      boot();
      delay = setTimeout(() => {
        if (abort.signal.aborted) return;
        if (frame.contentWindow) boot();
      }, 50);
    });

    return () => {
      abort.abort();
      startTimeoutRef.current = null;
      if (delay !== undefined) clearTimeout(delay);
    };
  }, [pack?.id]);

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
