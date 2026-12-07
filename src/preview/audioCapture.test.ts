import { afterEach, describe, expect, it, vi } from 'vitest';
import { AUDIO_BAND_COUNT, isAudioBands } from '../runtime/protocol';
import {
  AUDIO_FFT_SIZE,
  AUDIO_SMOOTHING,
  MICROPHONE_CONSTRAINTS,
  NO_AUDIO_TRACK_ERROR,
  classifyMediaError,
  createBandPump,
  createCaptureSession,
  grantCapture,
  invalidateCapture,
  startMicrophone,
  startTabAudio,
  stopStream,
  tabAudioConstraints,
} from './audioCapture';

class FakeAnalyser {
  fftSize = 2048;
  smoothingTimeConstant = 0.8;
  connect = vi.fn();
  disconnect = vi.fn();

  get frequencyBinCount() {
    return this.fftSize / 2;
  }

  getByteFrequencyData(buffer: Uint8Array) {
    buffer[0] = 255;
    for (let i = 1; i < buffer.length; i++) buffer[i] = 0;
  }
}

class FakeAudioContext {
  state: AudioContextState = 'running';
  destination = { id: 'destination' };
  analyser = new FakeAnalyser();
  source = { connect: vi.fn(), disconnect: vi.fn() };
  resume = vi.fn(async () => {
    this.state = 'running';
  });
  close = vi.fn(async () => {
    this.state = 'closed';
  });
  createAnalyser = vi.fn(() => this.analyser);
  createMediaStreamSource = vi.fn(() => this.source);
}

function fakeTrack(kind: 'audio' | 'video') {
  const track = {
    kind,
    enabled: true,
    readyState: 'live' as MediaStreamTrackState,
    onended: null as ((this: MediaStreamTrack, ev: Event) => void) | null,
    stop: vi.fn(function stop(this: { readyState: MediaStreamTrackState }) {
      this.readyState = 'ended';
    }),
  };
  return track as unknown as MediaStreamTrack & { stop: ReturnType<typeof vi.fn> };
}

function fakeStream(kinds: Array<'audio' | 'video'>): MediaStream {
  const tracks = kinds.map(fakeTrack);
  return {
    getTracks: () => tracks,
    getAudioTracks: () => tracks.filter((track) => track.kind === 'audio'),
    getVideoTracks: () => tracks.filter((track) => track.kind === 'video'),
  } as unknown as MediaStream;
}

function createRaf() {
  const pending = new Map<number, FrameRequestCallback>();
  let next = 1;
  return {
    raf(callback: FrameRequestCallback) {
      const id = next++;
      pending.set(id, callback);
      return id;
    },
    caf(id: number) {
      pending.delete(id);
    },
    flush() {
      const callbacks = [...pending.values()];
      pending.clear();
      for (const callback of callbacks) callback(0);
    },
    size() {
      return pending.size;
    },
  };
}

function setVisibility(state: DocumentVisibilityState) {
  Object.defineProperty(document, 'visibilityState', { configurable: true, value: state });
  Object.defineProperty(document, 'hidden', { configurable: true, value: state !== 'visible' });
  document.dispatchEvent(new Event('visibilitychange'));
}

afterEach(() => {
  setVisibility('visible');
});

describe('startMicrophone', () => {
  it('requests audio with processing disabled', async () => {
    const getUserMedia = vi.fn(async () => fakeStream(['audio']));
    const devices = { getUserMedia } as unknown as MediaDevices;
    await startMicrophone(devices);
    expect(getUserMedia).toHaveBeenCalledWith(MICROPHONE_CONSTRAINTS);
  });
});

describe('startTabAudio', () => {
  it('requests display media, disables video, and leaves tracks running until stopStream', async () => {
    const stream = fakeStream(['audio', 'video']);
    const getDisplayMedia = vi.fn(async () => stream);
    const devices = { getDisplayMedia } as unknown as MediaDevices;
    const result = await startTabAudio(devices);
    expect(getDisplayMedia).toHaveBeenCalledWith(tabAudioConstraints());
    expect(result.getVideoTracks()[0]?.enabled).toBe(false);
    expect(result.getVideoTracks()[0]?.stop).not.toHaveBeenCalled();
    expect(result.getAudioTracks()[0]?.stop).not.toHaveBeenCalled();
    stopStream(result);
    expect(result.getVideoTracks()[0]?.stop).toHaveBeenCalled();
    expect(result.getAudioTracks()[0]?.stop).toHaveBeenCalled();
  });

  it('throws no-audio-track and stops leftover tracks when the share has no audio', async () => {
    const stream = fakeStream(['video']);
    const getDisplayMedia = vi.fn(async () => stream);
    const devices = { getDisplayMedia } as unknown as MediaDevices;
    await expect(startTabAudio(devices)).rejects.toThrow(NO_AUDIO_TRACK_ERROR);
    expect(stream.getVideoTracks()[0]?.stop).toHaveBeenCalled();
  });

  it('retries getDisplayMedia with simple constraints after a rich-constraint TypeError', async () => {
    const stream = fakeStream(['audio', 'video']);
    const getDisplayMedia = vi
      .fn()
      .mockRejectedValueOnce(Object.assign(new Error('bad constraint'), { name: 'TypeError' }))
      .mockResolvedValueOnce(stream);
    const devices = { getDisplayMedia } as unknown as MediaDevices;
    const result = await startTabAudio(devices);
    expect(getDisplayMedia).toHaveBeenNthCalledWith(1, tabAudioConstraints());
    expect(getDisplayMedia).toHaveBeenNthCalledWith(2, { video: true, audio: true });
    expect(result).toBe(stream);
  });

  it('retries getDisplayMedia after OverconstrainedError and NotSupportedError', async () => {
    const stream = fakeStream(['audio', 'video']);
    const getDisplayMedia = vi
      .fn()
      .mockRejectedValueOnce(Object.assign(new Error('over'), { name: 'OverconstrainedError' }))
      .mockResolvedValueOnce(stream)
      .mockRejectedValueOnce(Object.assign(new Error('nope'), { name: 'NotSupportedError' }))
      .mockResolvedValueOnce(stream);
    const devices = { getDisplayMedia } as unknown as MediaDevices;
    await startTabAudio(devices);
    await startTabAudio(devices);
    expect(getDisplayMedia).toHaveBeenCalledTimes(4);
    expect(getDisplayMedia).toHaveBeenNthCalledWith(2, { video: true, audio: true });
    expect(getDisplayMedia).toHaveBeenNthCalledWith(4, { video: true, audio: true });
  });

  it('does not retry getDisplayMedia after NotAllowedError', async () => {
    const getDisplayMedia = vi
      .fn()
      .mockRejectedValue(Object.assign(new Error('nope'), { name: 'NotAllowedError' }));
    const devices = { getDisplayMedia } as unknown as MediaDevices;
    await expect(startTabAudio(devices)).rejects.toMatchObject({ name: 'NotAllowedError' });
    expect(getDisplayMedia).toHaveBeenCalledTimes(1);
  });
});

describe('classifyMediaError', () => {
  it('distinguishes abort, deny, missing API, and no-audio-track', () => {
    expect(classifyMediaError(Object.assign(new Error('x'), { name: 'AbortError' }))).toBe('abort');
    expect(classifyMediaError(Object.assign(new Error('x'), { name: 'NotAllowedError' }))).toBe(
      'denied',
    );
    expect(classifyMediaError(Object.assign(new Error('x'), { name: 'SecurityError' }))).toBe(
      'denied',
    );
    expect(classifyMediaError(Object.assign(new Error('x'), { name: 'NotFoundError' }))).toBe(
      'missing-api',
    );
    expect(classifyMediaError(Object.assign(new Error('x'), { name: 'TypeError' }))).toBe(
      'missing-api',
    );
    expect(classifyMediaError(Object.assign(new Error('x'), { name: 'OverconstrainedError' }))).toBe(
      'missing-api',
    );
    expect(classifyMediaError(Object.assign(new Error('x'), { name: 'NotSupportedError' }))).toBe(
      'missing-api',
    );
    expect(classifyMediaError(new Error(NO_AUDIO_TRACK_ERROR))).toBe('no-audio-track');
  });
});

describe('createBandPump', () => {
  it('posts dense 128-band arrays from a 128-byte FFT and never connects to destination', () => {
    const context = new FakeAudioContext();
    const posted: number[][] = [];
    const frames = createRaf();
    const pump = createBandPump({
      stream: fakeStream(['audio']),
      audioContext: context as unknown as AudioContext,
      post: (bands) => posted.push(bands),
      isActive: () => true,
      requestAnimationFrame: frames.raf,
      cancelAnimationFrame: frames.caf,
    });
    expect(context.analyser.fftSize).toBe(AUDIO_FFT_SIZE);
    expect(context.analyser.smoothingTimeConstant).toBe(AUDIO_SMOOTHING);
    expect(context.source.connect).toHaveBeenCalledWith(context.analyser);
    expect(context.analyser.connect).not.toHaveBeenCalled();
    expect(context.source.connect).not.toHaveBeenCalledWith(context.destination);
    frames.flush();
    expect(posted).toHaveLength(1);
    expect(posted[0]).toHaveLength(AUDIO_BAND_COUNT);
    expect(Object.getPrototypeOf(posted[0])).toBe(Array.prototype);
    expect(isAudioBands(posted[0])).toBe(true);
    expect(posted[0]?.[0]).toBe(1);
    pump.stop();
    frames.flush();
    expect(posted).toHaveLength(1);
    expect(context.close).not.toHaveBeenCalled();
    void context.close();
    expect(context.close).toHaveBeenCalled();
  });

  it('pauses posts while hidden and resumes the context when visible again', () => {
    const context = new FakeAudioContext();
    const posted: number[][] = [];
    const frames = createRaf();
    const pump = createBandPump({
      stream: fakeStream(['audio']),
      audioContext: context as unknown as AudioContext,
      post: (bands) => posted.push(bands),
      isActive: () => document.visibilityState === 'visible',
      requestAnimationFrame: frames.raf,
      cancelAnimationFrame: frames.caf,
    });
    frames.flush();
    expect(posted).toHaveLength(1);
    setVisibility('hidden');
    expect(frames.size()).toBe(0);
    frames.flush();
    expect(posted).toHaveLength(1);
    setVisibility('visible');
    expect(context.resume).toHaveBeenCalled();
    frames.flush();
    expect(posted).toHaveLength(2);
    pump.stop();
  });
});

describe('grantCapture', () => {
  it('stops a late grant after pack change and never starts a pump', async () => {
    let resolveStream: ((stream: MediaStream) => void) | undefined;
    const getUserMedia = vi.fn(
      () =>
        new Promise<MediaStream>((resolve) => {
          resolveStream = resolve;
        }),
    );
    const devices = {
      getUserMedia,
      getDisplayMedia: vi.fn(),
    } as unknown as MediaDevices;
    const context = new FakeAudioContext();
    const post = vi.fn();
    const session = createCaptureSession();
    const pending = grantCapture(session, 'microphone', {
      devices,
      createContext: () => context as unknown as AudioContext,
      post,
      isActive: () => true,
      onEnded: () => {},
    });
    expect(session.pending).toBe(true);
    const stream = fakeStream(['audio']);
    invalidateCapture(session);
    resolveStream?.(stream);
    await expect(pending).resolves.toBe('cancelled');
    expect(stream.getTracks()[0]?.stop).toHaveBeenCalled();
    expect(context.close).toHaveBeenCalled();
    expect(post).not.toHaveBeenCalled();
    expect(session.pump).toBeNull();
    expect(session.pending).toBe(false);
  });
});
