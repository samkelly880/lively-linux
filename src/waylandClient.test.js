import { describe, expect, it, vi } from 'vitest';
import {
  killRendererChild,
  markOwnedWindow,
  startWaylandClient,
} from '../engine/extension/waylandClient.js';

describe('WaylandClient helper', () => {
  it('constructs Shell 46-48 WaylandClient as new(context, launcher) then spawnv(display)', () => {
    const calls = [];
    const client = {
      spawnv(display, argv) {
        if (arguments.length !== 2)
          throw new Error(`spawnv expects (display, argv), got ${arguments.length}`);
        calls.push(['spawnv', display, argv]);
        return { kind: 'child' };
      },
      get_subprocess() {
        throw new Error('get_subprocess is Shell 49-only');
      },
    };
    const WaylandClient = {
      new(context, launcher) {
        if (arguments.length !== 2)
          throw new Error(`new() expects (context, launcher), got ${arguments.length}`);
        calls.push(['new', context, launcher]);
        return client;
      },
    };
    const argv = ['gjs', '-m', 'renderer.js'];
    const result = startWaylandClient(WaylandClient, {
      context: 'ctx',
      display: 'disp',
      launcher: 'lnch',
      argv,
    });
    expect(calls).toEqual([
      ['new', 'ctx', 'lnch'],
      ['spawnv', 'disp', argv],
    ]);
    expect(result.client).toBe(client);
    expect(result.subprocess).toEqual({ kind: 'child' });
  });

  it('uses new_subprocess on Shell 49 and does not call new()', () => {
    const argv = ['gjs', '-m', 'renderer.js'];
    const client49 = { get_subprocess: () => ({ kind: '49' }) };
    const WaylandClient49 = {
      new_subprocess: vi.fn(() => client49),
      new() {
        throw new Error('new() is removed on Shell 49');
      },
    };
    const started49 = startWaylandClient(WaylandClient49, {
      context: 'ctx',
      display: 'disp',
      launcher: 'lnch',
      argv,
    });
    expect(WaylandClient49.new_subprocess).toHaveBeenCalledWith('ctx', 'lnch', argv);
    expect(started49.subprocess).toEqual({ kind: '49' });
  });

  it('marks owned windows desktop and sticky so they survive workspace switches', () => {
    const window = { stick: vi.fn() };
    const client = {
      make_desktop: vi.fn(),
      hide_from_window_list: vi.fn(),
    };
    markOwnedWindow(client, window);
    expect(client.make_desktop).toHaveBeenCalledWith(window);
    expect(window.stick).toHaveBeenCalledTimes(1);
    expect(client.hide_from_window_list).toHaveBeenCalledWith(window);
  });

  it('kills the stored subprocess without waiting or iterating the Shell loop', () => {
    const subprocess = {
      send_signal: vi.fn(),
      force_exit: vi.fn(),
      wait: vi.fn(),
    };
    killRendererChild(subprocess);
    expect(subprocess.send_signal).toHaveBeenCalledWith(15);
    expect(subprocess.force_exit).toHaveBeenCalledTimes(1);
    expect(subprocess.wait).not.toHaveBeenCalled();
  });
});
