import { createRef } from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { WallpaperPack } from '../types';
import { AUDIO_PROMPT_COPY } from './AudioPrompt';
import { MICROPHONE_CONSTRAINTS } from './audioCapture';

const { bootLivelyProperties, waitForWallpaperReady, postLivelyAudio } = vi.hoisted(() => ({
  bootLivelyProperties: vi.fn(),
  waitForWallpaperReady: vi.fn(() => ({
    promise: Promise.resolve('ready' as const),
    startTimeout: () => {},
  })),
  postLivelyAudio: vi.fn(),
}));

vi.mock('../runtime/host', async () => {
  const actual = await vi.importActual<typeof import('../runtime/host')>('../runtime/host');
  postLivelyAudio.mockImplementation((frame, bands) => actual.postLivelyAudio(frame, bands));
  return {
    ...actual,
    bootLivelyProperties,
    waitForWallpaperReady,
    postLivelyAudio,
  };
});

import { Preview } from './Preview';

const pack: WallpaperPack = {
  id: 'web-demo',
  title: 'Web Demo',
  badge: 'web',
  entryUrl: '/wallpapers/web-demo/index.html',
  thumbnailUrl: null,
  audioEnabled: false,
  properties: {
    speed: { type: 'slider', value: 1 },
    palette: { type: 'dropdown', value: 0 },
    label: { type: 'label', value: 'Skip' },
    folder: { type: 'folderDropdown', value: 'tex/' },
  },
};

const audioPack: WallpaperPack = {
  id: 'visualizer',
  title: 'Spectrum',
  badge: 'web',
  entryUrl: '/wallpapers/visualizer/index.html',
  thumbnailUrl: null,
  audioEnabled: true,
  properties: {
    sensitivity: { type: 'slider', value: 1 },
    colour: { type: 'color', value: '#4ea1ff' },
  },
};

const otherAudioPack: WallpaperPack = {
  ...audioPack,
  id: 'visualizer-2',
  title: 'Spectrum Two',
  entryUrl: '/wallpapers/visualizer/index.html',
};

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
  return {
    kind,
    enabled: true,
    readyState: 'live' as MediaStreamTrackState,
    onended: null as ((this: MediaStreamTrack, ev: Event) => void) | null,
    stop: vi.fn(function stop(this: { readyState: MediaStreamTrackState }) {
      this.readyState = 'ended';
    }),
  };
}

function fakeStream(kinds: Array<'audio' | 'video'>) {
  const tracks = kinds.map(fakeTrack);
  return {
    getTracks: () => tracks,
    getAudioTracks: () => tracks.filter((track) => track.kind === 'audio'),
    getVideoTracks: () => tracks.filter((track) => track.kind === 'video'),
  };
}

function renderPreview(next: WallpaperPack, iframeRef = createRef<HTMLIFrameElement>()) {
  return {
    iframeRef,
    ...render(<Preview pack={next} values={{}} iframeRef={iframeRef} />),
  };
}

describe('Preview runtime boot', () => {
  beforeEach(() => {
    bootLivelyProperties.mockClear();
    waitForWallpaperReady.mockClear();
  });

  it('keeps unique-origin sandbox and boots schema extras overlaid with passed values', async () => {
    render(
      <Preview
        pack={pack}
        values={{ speed: 1.6, palette: 0 }}
        iframeRef={createRef<HTMLIFrameElement>()}
      />,
    );
    const iframe = screen.getByTitle('Web Demo');
    expect(iframe).toHaveAttribute('sandbox', 'allow-scripts');
    expect(iframe.getAttribute('sandbox')).not.toContain('allow-same-origin');
    expect(iframe).toHaveAttribute('src', '/wallpapers/web-demo/index.html');
    await vi.waitFor(() => {
      expect(bootLivelyProperties).toHaveBeenCalled();
    });
    const values = bootLivelyProperties.mock.calls[0]?.[1];
    expect(values).toEqual({ speed: 1.6, palette: 0, folder: 'tex/' });
  });

  it('lets passed interactive values win over schema defaults of the same name', async () => {
    render(
      <Preview
        pack={pack}
        values={{ speed: 9, folder: 'override/' }}
        iframeRef={createRef<HTMLIFrameElement>()}
      />,
    );
    await vi.waitFor(() => {
      expect(bootLivelyProperties).toHaveBeenCalled();
    });
    expect(bootLivelyProperties.mock.calls[0]?.[1]).toMatchObject({
      speed: 9,
      folder: 'override/',
      palette: 0,
    });
  });

  it('re-posts the latest values 50ms later without re-booting on value rerenders', async () => {
    vi.useFakeTimers();
    const iframeRef = createRef<HTMLIFrameElement>();
    const { rerender } = render(
      <Preview pack={pack} values={{ speed: 1 }} iframeRef={iframeRef} />,
    );
    await Promise.resolve();
    const before = bootLivelyProperties.mock.calls.length;
    expect(before).toBeGreaterThan(0);
    rerender(<Preview pack={pack} values={{ speed: 1.8 }} iframeRef={iframeRef} />);
    expect(bootLivelyProperties.mock.calls.length).toBe(before);
    vi.advanceTimersByTime(49);
    expect(bootLivelyProperties.mock.calls.length).toBe(before);
    vi.advanceTimersByTime(1);
    expect(bootLivelyProperties.mock.calls.length).toBeGreaterThan(before);
    expect(bootLivelyProperties.mock.calls.at(-1)?.[1]).toMatchObject({ speed: 1.8, folder: 'tex/' });
    vi.useRealTimers();
  });
});

describe('Preview audio overlay', () => {
  let getUserMedia: ReturnType<typeof vi.fn>;
  let getDisplayMedia: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    bootLivelyProperties.mockClear();
    waitForWallpaperReady.mockClear();
    postLivelyAudio.mockClear();
    getUserMedia = vi.fn(async () => fakeStream(['audio']));
    getDisplayMedia = vi.fn(async () => fakeStream(['audio', 'video']));
    Object.defineProperty(navigator, 'mediaDevices', {
      configurable: true,
      value: { getUserMedia, getDisplayMedia },
    });
    vi.stubGlobal('AudioContext', FakeAudioContext);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('shows the overlay for audioEnabled packs and not for web-demo', () => {
    const { rerender } = render(
      <Preview pack={audioPack} values={{}} iframeRef={createRef<HTMLIFrameElement>()} />,
    );
    expect(screen.getByRole('dialog', { name: AUDIO_PROMPT_COPY.heading })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: AUDIO_PROMPT_COPY.microphone })).toHaveFocus();
    const iframe = screen.getByTitle('Spectrum');
    expect(iframe).toHaveAttribute('sandbox', 'allow-scripts');
    expect(iframe.getAttribute('allow')).toBeNull();
    expect(iframe).toHaveClass('preview-iframe--blocked');
    rerender(<Preview pack={pack} values={{}} iframeRef={createRef<HTMLIFrameElement>()} />);
    expect(screen.queryByRole('dialog', { name: AUDIO_PROMPT_COPY.heading })).not.toBeInTheDocument();
    expect(screen.getByTitle('Web Demo').getAttribute('allow')).toBeNull();
  });

  it('disables source buttons while a prompt is pending', async () => {
    let resolveStream: ((stream: ReturnType<typeof fakeStream>) => void) | undefined;
    getUserMedia.mockImplementation(
      () =>
        new Promise((resolve) => {
          resolveStream = resolve;
        }),
    );
    renderPreview(audioPack);
    await userEvent.click(screen.getByRole('button', { name: AUDIO_PROMPT_COPY.microphone }));
    expect(screen.getByRole('button', { name: AUDIO_PROMPT_COPY.microphone })).toBeDisabled();
    expect(screen.getByRole('button', { name: AUDIO_PROMPT_COPY.tab })).toBeDisabled();
    resolveStream?.(fakeStream(['audio']));
    await vi.waitFor(() => {
      expect(screen.getByRole('button', { name: AUDIO_PROMPT_COPY.stop })).toBeInTheDocument();
    });
  });

  it('calls getUserMedia with the locked microphone constraints', async () => {
    renderPreview(audioPack);
    await userEvent.click(screen.getByRole('button', { name: AUDIO_PROMPT_COPY.microphone }));
    expect(getUserMedia).toHaveBeenCalledWith(MICROPHONE_CONSTRAINTS);
    await vi.waitFor(() => {
      expect(screen.getByText(AUDIO_PROMPT_COPY.listeningMic)).toBeInTheDocument();
    });
  });

  it('calls getDisplayMedia for tab audio', async () => {
    renderPreview(audioPack);
    await userEvent.click(screen.getByRole('button', { name: AUDIO_PROMPT_COPY.tab }));
    expect(getDisplayMedia).toHaveBeenCalled();
    await vi.waitFor(() => {
      expect(screen.getByText(AUDIO_PROMPT_COPY.listeningTab)).toBeInTheDocument();
    });
  });

  it('hides the dialog on skip and Escape, leaves Listen, and does not post audio', async () => {
    const { unmount } = renderPreview(audioPack);
    await userEvent.click(screen.getByRole('button', { name: AUDIO_PROMPT_COPY.skip }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: AUDIO_PROMPT_COPY.listen })).toBeInTheDocument();
    expect(postLivelyAudio).not.toHaveBeenCalled();
    unmount();
    renderPreview(audioPack);
    fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' });
    expect(screen.getByRole('button', { name: AUDIO_PROMPT_COPY.listen })).toBeInTheDocument();
    expect(postLivelyAudio).not.toHaveBeenCalled();
  });

  it('posts 128 finite bands after a mock grant and restores the overlay on Stop', async () => {
    const stream = fakeStream(['audio']);
    getUserMedia.mockResolvedValue(stream);
    renderPreview(audioPack);
    await userEvent.click(screen.getByRole('button', { name: AUDIO_PROMPT_COPY.microphone }));
    await vi.waitFor(() => {
      expect(screen.getByRole('button', { name: AUDIO_PROMPT_COPY.stop })).toBeInTheDocument();
    });
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(screen.getByTitle('Spectrum')).not.toHaveClass('preview-iframe--blocked');
    await vi.waitFor(() => {
      expect(postLivelyAudio).toHaveBeenCalled();
    });
    const bands = postLivelyAudio.mock.calls[0]?.[1] as number[];
    expect(bands).toHaveLength(128);
    expect(bands.every((value) => typeof value === 'number' && Number.isFinite(value))).toBe(true);
    await userEvent.click(screen.getByRole('button', { name: AUDIO_PROMPT_COPY.stop }));
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    expect(stream.getTracks()[0]?.stop).toHaveBeenCalled();
  });

  it('restores the overlay when the live audio track ends', async () => {
    const stream = fakeStream(['audio']);
    getUserMedia.mockResolvedValue(stream);
    renderPreview(audioPack);
    await userEvent.click(screen.getByRole('button', { name: AUDIO_PROMPT_COPY.microphone }));
    await vi.waitFor(() => {
      expect(screen.getByRole('button', { name: AUDIO_PROMPT_COPY.stop })).toBeInTheDocument();
    });
    const ended = stream.getAudioTracks()[0];
    ended?.onended?.call(ended as unknown as MediaStreamTrack, new Event('ended'));
    await vi.waitFor(() => {
      expect(screen.getByRole('dialog')).toBeInTheDocument();
    });
  });

  it('stops tracks when switching to Fluid and when switching audio packs', async () => {
    const stream = fakeStream(['audio']);
    getUserMedia.mockResolvedValue(stream);
    const iframeRef = createRef<HTMLIFrameElement>();
    const { rerender } = render(
      <Preview pack={audioPack} values={{}} iframeRef={iframeRef} />,
    );
    await userEvent.click(screen.getByRole('button', { name: AUDIO_PROMPT_COPY.microphone }));
    await vi.waitFor(() => {
      expect(screen.getByRole('button', { name: AUDIO_PROMPT_COPY.stop })).toBeInTheDocument();
    });
    rerender(<Preview pack={pack} values={{}} iframeRef={iframeRef} />);
    expect(stream.getTracks()[0]?.stop).toHaveBeenCalled();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();

    const second = fakeStream(['audio']);
    getUserMedia.mockResolvedValue(second);
    rerender(<Preview pack={audioPack} values={{}} iframeRef={iframeRef} />);
    await userEvent.click(screen.getByRole('button', { name: AUDIO_PROMPT_COPY.microphone }));
    await vi.waitFor(() => {
      expect(screen.getByRole('button', { name: AUDIO_PROMPT_COPY.stop })).toBeInTheDocument();
    });
    rerender(<Preview pack={otherAudioPack} values={{}} iframeRef={iframeRef} />);
    expect(second.getTracks()[0]?.stop).toHaveBeenCalled();
    expect(screen.getByRole('dialog', { name: AUDIO_PROMPT_COPY.heading })).toBeInTheDocument();
    expect(screen.getByTitle('Spectrum Two')).toBeInTheDocument();
  });

  it('shows denied copy for NotAllowedError and stays quiet on AbortError', async () => {
    getUserMedia.mockRejectedValueOnce(Object.assign(new Error('nope'), { name: 'NotAllowedError' }));
    renderPreview(audioPack);
    await userEvent.click(screen.getByRole('button', { name: AUDIO_PROMPT_COPY.microphone }));
    expect(await screen.findByText(AUDIO_PROMPT_COPY.denied)).toBeInTheDocument();
    expect(screen.getByRole('dialog')).toBeInTheDocument();

    getUserMedia.mockRejectedValueOnce(Object.assign(new Error('dismiss'), { name: 'AbortError' }));
    await userEvent.click(screen.getByRole('button', { name: AUDIO_PROMPT_COPY.microphone }));
    await vi.waitFor(() => {
      expect(screen.queryByText(AUDIO_PROMPT_COPY.denied)).not.toBeInTheDocument();
    });
    expect(screen.getByRole('dialog')).toBeInTheDocument();
  });

  it('returns focus to Use microphone after picker denial, no-audio share, and missing API', async () => {
    let rejectMic: ((error: Error) => void) | undefined;
    getUserMedia.mockImplementationOnce(
      () =>
        new Promise((_, reject) => {
          rejectMic = reject;
        }),
    );
    renderPreview(audioPack);
    const mic = screen.getByRole('button', { name: AUDIO_PROMPT_COPY.microphone });
    await userEvent.click(mic);
    mic.blur();
    expect(mic).not.toHaveFocus();
    rejectMic?.(Object.assign(new Error('nope'), { name: 'NotAllowedError' }));
    expect(await screen.findByText(AUDIO_PROMPT_COPY.denied)).toBeInTheDocument();
    expect(mic).toHaveFocus();

    let resolveTab: ((stream: ReturnType<typeof fakeStream>) => void) | undefined;
    getDisplayMedia.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          resolveTab = resolve;
        }),
    );
    await userEvent.click(screen.getByRole('button', { name: AUDIO_PROMPT_COPY.tab }));
    mic.blur();
    expect(mic).not.toHaveFocus();
    resolveTab?.(fakeStream(['video']));
    expect(await screen.findByText(AUDIO_PROMPT_COPY.noAudio)).toBeInTheDocument();
    expect(mic).toHaveFocus();

    Object.defineProperty(navigator, 'mediaDevices', {
      configurable: true,
      value: undefined,
    });
    mic.blur();
    await userEvent.click(mic);
    expect(await screen.findByText(AUDIO_PROMPT_COPY.missingApi)).toBeInTheDocument();
    expect(mic).toHaveFocus();
  });

  it('mounts an empty assertive live region before filling error text', async () => {
    getUserMedia.mockRejectedValueOnce(Object.assign(new Error('nope'), { name: 'NotAllowedError' }));
    renderPreview(audioPack);
    const live = document.querySelector('.audio-prompt-error');
    expect(live).toHaveAttribute('aria-live', 'assertive');
    expect(live).toHaveTextContent('');
    await userEvent.click(screen.getByRole('button', { name: AUDIO_PROMPT_COPY.microphone }));
    expect(await screen.findByText(AUDIO_PROMPT_COPY.denied)).toBeInTheDocument();
    expect(live).toHaveTextContent(AUDIO_PROMPT_COPY.denied);
  });

  it('shows the no-audio copy when a tab share has no audio track', async () => {
    getDisplayMedia.mockResolvedValueOnce(fakeStream(['video']));
    renderPreview(audioPack);
    await userEvent.click(screen.getByRole('button', { name: AUDIO_PROMPT_COPY.tab }));
    expect(await screen.findByText(AUDIO_PROMPT_COPY.noAudio)).toBeInTheDocument();
  });

  it('keeps sandbox allow-scripts only and never sets allow', () => {
    renderPreview(audioPack);
    const iframe = screen.getByTitle('Spectrum');
    expect(iframe.getAttribute('sandbox')).toBe('allow-scripts');
    expect(iframe.getAttribute('allow')).toBeNull();
  });

  it('shows the missing-API copy when mediaDevices is absent', async () => {
    Object.defineProperty(navigator, 'mediaDevices', {
      configurable: true,
      value: undefined,
    });
    renderPreview(audioPack);
    await userEvent.click(screen.getByRole('button', { name: AUDIO_PROMPT_COPY.microphone }));
    expect(await screen.findByText(AUDIO_PROMPT_COPY.missingApi)).toBeInTheDocument();
  });
});
