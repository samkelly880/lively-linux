import { useLayoutEffect, useRef, useState, type RefObject } from 'react';
import {
  bootLivelyProperties,
  postLivelyAudio,
  valuesFromSchema,
  waitForWallpaperReady,
} from '../runtime/host';
import type { WallpaperPack } from '../types';
import { AudioPrompt, type AudioPromptError, type AudioPromptMode, type AudioPromptSource } from './AudioPrompt';
import {
  createCaptureSession,
  grantCapture,
  invalidateCapture,
  stopCapture,
  type CaptureSource,
} from './audioCapture';

interface PreviewProps {
  pack: WallpaperPack | undefined;
  values: Record<string, unknown>;
  iframeRef: RefObject<HTMLIFrameElement | null>;
}

export function Preview({ pack, values, iframeRef }: PreviewProps) {
  const startTimeoutRef = useRef<(() => void) | null>(null);
  const valuesRef = useRef(values);
  valuesRef.current = values;
  const sessionRef = useRef(createCaptureSession());
  const packRef = useRef(pack);
  packRef.current = pack;
  const [audioMode, setAudioMode] = useState<AudioPromptMode>('chooser');
  const [audioError, setAudioError] = useState<AudioPromptError>(null);
  const [audioSource, setAudioSource] = useState<AudioPromptSource>(null);
  const [audioPending, setAudioPending] = useState(false);
  const [focusToken, setFocusToken] = useState(0);

  const chooserOpen = Boolean(pack?.audioEnabled && audioMode === 'chooser');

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

  useLayoutEffect(() => {
    invalidateCapture(sessionRef.current);
    setAudioPending(false);
    setAudioError(null);
    setAudioSource(null);
    setAudioMode('chooser');
    return () => {
      invalidateCapture(sessionRef.current);
      setAudioPending(false);
    };
  }, [pack?.id, pack?.audioEnabled]);

  async function startSource(source: CaptureSource) {
    if (!pack?.audioEnabled || sessionRef.current.pending) return;
    const frame = iframeRef.current;
    const contentWindow = frame?.contentWindow ?? null;
    const packId = pack.id;
    setAudioPending(true);
    setAudioError(null);
    const result = await grantCapture(sessionRef.current, source, {
      post: (bands) => {
        const live = iframeRef.current;
        if (live) postLivelyAudio(live, bands);
      },
      isActive: () => {
        const current = packRef.current;
        return (
          document.visibilityState === 'visible' &&
          current?.audioEnabled === true &&
          current.id === packId &&
          iframeRef.current?.contentWindow === contentWindow
        );
      },
      onEnded: () => {
        stopListening();
      },
    });
    setAudioPending(sessionRef.current.pending);
    if (packRef.current?.id !== packId) return;
    if (result === 'live') {
      setAudioSource(source);
      setAudioError(null);
      setAudioMode('listening');
      return;
    }
    if (result === 'cancelled') {
      return;
    }
    if (result === 'abort') {
      setAudioError(null);
      setAudioMode('chooser');
      setFocusToken((token) => token + 1);
      return;
    }
    setAudioError(result === 'no-audio-track' ? 'no-audio' : result);
    setAudioMode('chooser');
    setFocusToken((token) => token + 1);
  }

  function skipPrompt() {
    if (sessionRef.current.pending) {
      invalidateCapture(sessionRef.current);
      setAudioPending(false);
    }
    setAudioError(null);
    setAudioSource(null);
    setAudioMode('skipped');
  }

  function stopListening() {
    stopCapture(sessionRef.current);
    setAudioPending(false);
    setAudioSource(null);
    setAudioError(null);
    setAudioMode('chooser');
  }

  return (
    <section className="preview" aria-label="Desktop preview">
      {pack ? (
        <iframe
          key={pack.id}
          ref={iframeRef}
          title={pack.title}
          src={pack.entryUrl}
          sandbox="allow-scripts"
          inert={chooserOpen}
          className={chooserOpen ? 'preview-iframe--blocked' : undefined}
          onLoad={(event) => {
            event.currentTarget.dataset.livelyLoaded = '1';
            startTimeoutRef.current?.();
          }}
        />
      ) : null}
      {pack?.audioEnabled ? (
        <AudioPrompt
          mode={audioMode}
          error={audioError}
          source={audioSource}
          pending={audioPending}
          focusToken={focusToken}
          onMicrophone={() => {
            void startSource('microphone');
          }}
          onTab={() => {
            void startSource('tab');
          }}
          onSkip={skipPrompt}
          onStop={stopListening}
          onListen={() => {
            setAudioError(null);
            setAudioMode('chooser');
          }}
        />
      ) : null}
    </section>
  );
}
