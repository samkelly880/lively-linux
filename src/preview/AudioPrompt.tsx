import { useLayoutEffect, useRef } from 'react';

export type AudioPromptMode = 'chooser' | 'listening' | 'skipped';
export type AudioPromptError = 'denied' | 'no-audio' | 'missing-api' | null;
export type AudioPromptSource = 'microphone' | 'tab' | null;

export const AUDIO_PROMPT_COPY = {
  heading: 'Audio input',
  body: 'This wallpaper reacts to sound. Use the microphone, share a tab with audio, or skip and it will idle.',
  microphone: 'Use microphone',
  tab: 'Share tab audio',
  skip: 'Not now',
  listen: 'Listen',
  stop: 'Stop listening',
  listeningMic: 'Listening to microphone',
  listeningTab: 'Listening to tab audio',
  denied: 'Permission was denied. Try again or skip.',
  noAudio: 'That share had no audio. Pick a tab and enable sharing audio.',
  missingApi: 'Audio capture is not available in this browser.',
  tabHint: 'Tab share hears another browser tab, not system or Spotify audio. Enable “Share tab audio.”',
} as const;

interface AudioPromptProps {
  mode: AudioPromptMode;
  error: AudioPromptError;
  source: AudioPromptSource;
  pending: boolean;
  focusToken?: number;
  onMicrophone: () => void;
  onTab: () => void;
  onSkip: () => void;
  onStop: () => void;
  onListen: () => void;
}

export function AudioPrompt({
  mode,
  error,
  source,
  pending,
  focusToken = 0,
  onMicrophone,
  onTab,
  onSkip,
  onStop,
  onListen,
}: AudioPromptProps) {
  const microphoneRef = useRef<HTMLButtonElement>(null);
  const chipRef = useRef<HTMLButtonElement>(null);

  useLayoutEffect(() => {
    if (mode === 'chooser') {
      microphoneRef.current?.focus();
      return;
    }
    chipRef.current?.focus();
  }, [mode, focusToken]);

  if (mode === 'listening') {
    const status = source === 'tab' ? AUDIO_PROMPT_COPY.listeningTab : AUDIO_PROMPT_COPY.listeningMic;
    return (
      <div className="audio-chip">
        <p className="audio-chip-status">{status}</p>
        <button ref={chipRef} type="button" className="audio-chip-button" onClick={onStop}>
          {AUDIO_PROMPT_COPY.stop}
        </button>
      </div>
    );
  }

  if (mode === 'skipped') {
    return (
      <div className="audio-chip">
        <button ref={chipRef} type="button" className="audio-chip-button" onClick={onListen}>
          {AUDIO_PROMPT_COPY.listen}
        </button>
      </div>
    );
  }

  const errorText =
    error === 'denied'
      ? AUDIO_PROMPT_COPY.denied
      : error === 'no-audio'
        ? AUDIO_PROMPT_COPY.noAudio
        : error === 'missing-api'
          ? AUDIO_PROMPT_COPY.missingApi
          : null;

  return (
    <div
      className="audio-prompt"
      role="dialog"
      aria-modal="true"
      aria-labelledby="audio-prompt-title"
      onKeyDown={(event) => {
        if (event.key === 'Escape') {
          event.stopPropagation();
          onSkip();
        }
      }}
    >
      <div className="audio-prompt-card">
        <h2 id="audio-prompt-title">{AUDIO_PROMPT_COPY.heading}</h2>
        <p>{AUDIO_PROMPT_COPY.body}</p>
        {errorText ? (
          <p className="audio-prompt-error" aria-live="assertive">
            {errorText}
          </p>
        ) : null}
        <div className="audio-prompt-actions">
          <button
            ref={microphoneRef}
            type="button"
            className="audio-prompt-primary"
            disabled={pending}
            onClick={onMicrophone}
          >
            {AUDIO_PROMPT_COPY.microphone}
          </button>
          <button type="button" disabled={pending} onClick={onTab}>
            {AUDIO_PROMPT_COPY.tab}
          </button>
          <p className="audio-prompt-hint">{AUDIO_PROMPT_COPY.tabHint}</p>
          <button type="button" className="audio-prompt-skip" onClick={onSkip}>
            {AUDIO_PROMPT_COPY.skip}
          </button>
        </div>
      </div>
    </div>
  );
}
