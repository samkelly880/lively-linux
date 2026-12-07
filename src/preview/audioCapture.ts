import { mapByteFrequencyToLivelyBands } from '../runtime/audioBands';
import { AUDIO_BAND_COUNT } from '../runtime/protocol';

export const NO_AUDIO_TRACK_ERROR = 'no-audio-track';
export const AUDIO_FFT_SIZE = 256;
export const AUDIO_SMOOTHING = 0.65;

export const MICROPHONE_CONSTRAINTS: MediaStreamConstraints = {
  audio: {
    echoCancellation: false,
    noiseSuppression: false,
    autoGainControl: false,
  },
  video: false,
};

export type CaptureSource = 'microphone' | 'tab';
export type MediaErrorKind = 'abort' | 'denied' | 'no-audio-track' | 'missing-api';

export interface CaptureSession {
  generation: number;
  pending: boolean;
  stream: MediaStream | null;
  audioContext: AudioContext | null;
  pump: { stop: () => void } | null;
}

export interface BandPumpOptions {
  stream: MediaStream;
  audioContext: AudioContext;
  post: (bands: number[]) => void;
  isActive: () => boolean;
  requestAnimationFrame?: (callback: FrameRequestCallback) => number;
  cancelAnimationFrame?: (handle: number) => void;
  addVisibilityListener?: (listener: () => void) => () => void;
}

type TabAudioConstraints = MediaStreamConstraints & {
  systemAudio?: 'include' | 'exclude';
  monitorTypeSurfaces?: 'include' | 'exclude';
  selfBrowserSurface?: 'include' | 'exclude';
  preferCurrentTab?: boolean;
};

const TAB_CONSTRAINTS_SIMPLE: TabAudioConstraints = {
  video: true,
  audio: true,
};

export function tabAudioConstraints(): TabAudioConstraints {
  return {
    video: { displaySurface: 'browser' },
    audio: true,
    systemAudio: 'exclude',
    monitorTypeSurfaces: 'exclude',
    selfBrowserSurface: 'exclude',
    preferCurrentTab: false,
  };
}

export function createCaptureSession(): CaptureSession {
  return {
    generation: 0,
    pending: false,
    stream: null,
    audioContext: null,
    pump: null,
  };
}

export function classifyMediaError(error: unknown): MediaErrorKind {
  if (isNoAudioTrackError(error)) return 'no-audio-track';
  const name = errorName(error);
  if (name === 'AbortError') return 'abort';
  if (name === 'NotAllowedError' || name === 'SecurityError' || name === 'NotReadableError') {
    return 'denied';
  }
  if (
    name === 'NotFoundError' ||
    name === 'NotSupportedError' ||
    name === 'OverconstrainedError' ||
    name === 'TypeError'
  ) {
    return 'missing-api';
  }
  return 'denied';
}

export function resolveMediaDevices(injected?: MediaDevices | null): MediaDevices | null {
  if (injected) return injected;
  if (typeof navigator === 'undefined') return null;
  return navigator.mediaDevices ?? null;
}

export function hasCaptureMethod(devices: MediaDevices | null, source: CaptureSource): boolean {
  if (!devices) return false;
  if (source === 'microphone') return typeof devices.getUserMedia === 'function';
  return typeof devices.getDisplayMedia === 'function';
}

export function createAudioContextNow(): AudioContext {
  const Ctor =
    typeof AudioContext === 'function'
      ? AudioContext
      : (globalThis as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctor) {
    throw new Error('AudioContext is not available');
  }
  const context = new Ctor();
  void context.resume();
  return context;
}

export async function startMicrophone(devices: MediaDevices): Promise<MediaStream> {
  return devices.getUserMedia(MICROPHONE_CONSTRAINTS);
}

export async function startTabAudio(devices: MediaDevices): Promise<MediaStream> {
  const stream = await requestDisplayStream(devices);
  for (const track of stream.getVideoTracks()) {
    track.enabled = false;
  }
  const liveAudio = stream.getAudioTracks().some((track) => track.readyState !== 'ended');
  if (!liveAudio) {
    stopStream(stream);
    throw new Error(NO_AUDIO_TRACK_ERROR);
  }
  return stream;
}

export function stopStream(stream: MediaStream | null | undefined): void {
  if (!stream) return;
  for (const track of stream.getTracks()) {
    track.onended = null;
    track.stop();
  }
}

export function stopCapture(session: CaptureSession): void {
  session.pump?.stop();
  session.pump = null;
  stopStream(session.stream);
  session.stream = null;
  const context = session.audioContext;
  session.audioContext = null;
  if (context && context.state !== 'closed') {
    void context.close();
  }
}

export function invalidateCapture(session: CaptureSession): void {
  session.generation += 1;
  session.pending = false;
  stopCapture(session);
}

export function createBandPump(options: BandPumpOptions): { stop: () => void } {
  const raf = options.requestAnimationFrame ?? ((cb) => requestAnimationFrame(cb));
  const caf = options.cancelAnimationFrame ?? ((id) => cancelAnimationFrame(id));
  const analyser = options.audioContext.createAnalyser();
  analyser.fftSize = AUDIO_FFT_SIZE;
  analyser.smoothingTimeConstant = AUDIO_SMOOTHING;
  const source = options.audioContext.createMediaStreamSource(options.stream);
  source.connect(analyser);
  const bins = analyser.frequencyBinCount || AUDIO_BAND_COUNT;
  const bytes = new Uint8Array(bins);
  let rafId: number | null = null;
  let stopped = false;

  const tick: FrameRequestCallback = () => {
    if (stopped) return;
    rafId = null;
    if (options.isActive()) {
      analyser.getByteFrequencyData(bytes);
      options.post(mapByteFrequencyToLivelyBands(bytes));
    }
    if (!stopped && options.isActive()) {
      rafId = raf(tick);
    }
  };

  const onVisibility = () => {
    if (stopped) return;
    if (document.visibilityState === 'visible') {
      void options.audioContext.resume();
      if (rafId === null) rafId = raf(tick);
      return;
    }
    if (rafId !== null) {
      caf(rafId);
      rafId = null;
    }
  };

  const removeVisibility = (options.addVisibilityListener ?? defaultAddVisibility)(onVisibility);
  rafId = raf(tick);

  return {
    stop() {
      if (stopped) return;
      stopped = true;
      if (rafId !== null) {
        caf(rafId);
        rafId = null;
      }
      removeVisibility();
      source.disconnect();
      analyser.disconnect();
    },
  };
}

export interface GrantCaptureOptions {
  devices?: MediaDevices | null;
  createContext?: () => AudioContext;
  post: (bands: number[]) => void;
  isActive: () => boolean;
  onEnded: () => void;
  requestAnimationFrame?: BandPumpOptions['requestAnimationFrame'];
  cancelAnimationFrame?: BandPumpOptions['cancelAnimationFrame'];
  addVisibilityListener?: BandPumpOptions['addVisibilityListener'];
}

export async function grantCapture(
  session: CaptureSession,
  source: CaptureSource,
  options: GrantCaptureOptions,
): Promise<'live' | 'cancelled' | MediaErrorKind> {
  const generation = session.generation;
  session.pending = true;
  let context: AudioContext | null = null;
  try {
    const devices = resolveMediaDevices(options.devices);
    if (!hasCaptureMethod(devices, source) || !devices) {
      return 'missing-api';
    }
    const createContext = options.createContext ?? createAudioContextNow;
    context = createContext();
    session.audioContext = context;
    const stream =
      source === 'microphone' ? await startMicrophone(devices) : await startTabAudio(devices);
    if (generation !== session.generation) {
      stopStream(stream);
      await closeContext(context);
      if (session.audioContext === context) session.audioContext = null;
      return 'cancelled';
    }
    session.stream = stream;
    for (const track of stream.getAudioTracks()) {
      track.onended = () => {
        options.onEnded();
      };
    }
    session.pump = createBandPump({
      stream,
      audioContext: context,
      post: options.post,
      isActive: options.isActive,
      requestAnimationFrame: options.requestAnimationFrame,
      cancelAnimationFrame: options.cancelAnimationFrame,
      addVisibilityListener: options.addVisibilityListener,
    });
    return 'live';
  } catch (error) {
    if (context) {
      await closeContext(context);
      if (session.audioContext === context) session.audioContext = null;
    }
    if (generation !== session.generation) return 'cancelled';
    if (error instanceof Error && error.message === 'AudioContext is not available') {
      return 'missing-api';
    }
    return classifyMediaError(error);
  } finally {
    if (generation === session.generation) session.pending = false;
  }
}

function defaultAddVisibility(listener: () => void): () => void {
  document.addEventListener('visibilitychange', listener);
  return () => document.removeEventListener('visibilitychange', listener);
}

async function requestDisplayStream(devices: MediaDevices): Promise<MediaStream> {
  try {
    return await devices.getDisplayMedia(tabAudioConstraints() as MediaStreamConstraints);
  } catch (error) {
    const kind = classifyMediaError(error);
    if (kind === 'abort' || kind === 'denied') throw error;
    return devices.getDisplayMedia(TAB_CONSTRAINTS_SIMPLE as MediaStreamConstraints);
  }
}

function isNoAudioTrackError(error: unknown): boolean {
  return error instanceof Error && error.message === NO_AUDIO_TRACK_ERROR;
}

function errorName(error: unknown): string {
  if (error && typeof error === 'object' && 'name' in error && typeof error.name === 'string') {
    return error.name;
  }
  return '';
}

async function closeContext(context: AudioContext): Promise<void> {
  if (context.state === 'closed') return;
  try {
    await context.close();
  } catch {
    // already closed
  }
}
