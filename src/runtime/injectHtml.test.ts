import { describe, expect, it } from 'vitest';
import { injectLivelyRuntime, LIVELY_RUNTIME_SCRIPT } from './injectHtml';

describe('injectLivelyRuntime', () => {
  it('inserts a classic root-absolute script before </body>', () => {
    const html = '<html><body><p>hi</p></body></html>';
    const next = injectLivelyRuntime(html);
    expect(next).toContain(`${LIVELY_RUNTIME_SCRIPT}</body>`);
    expect(next).not.toMatch(/type=["']module["']/);
    expect(next).not.toContain('defer');
  });

  it('matches a case-insensitive </BODY>', () => {
    const html = '<HTML><BODY>x</BODY></HTML>';
    expect(injectLivelyRuntime(html)).toContain(`${LIVELY_RUNTIME_SCRIPT}</BODY>`);
  });

  it('falls back to </head> when body is missing', () => {
    const html = '<html><head><title>x</title></head></html>';
    expect(injectLivelyRuntime(html)).toContain(`${LIVELY_RUNTIME_SCRIPT}</head>`);
  });

  it('prepends when body and head are missing', () => {
    expect(injectLivelyRuntime('<p>bare</p>')).toBe(`${LIVELY_RUNTIME_SCRIPT}<p>bare</p>`);
  });

  it('uses a root-absolute src so nested FileName still resolves', () => {
    const html = '<html><body><h1>sub/index.html</h1></body></html>';
    expect(injectLivelyRuntime(html)).toContain('src="/lively-runtime.js"');
    expect(injectLivelyRuntime(html)).not.toContain('src="./lively-runtime.js"');
  });

  it('is idempotent on a second pass', () => {
    const once = injectLivelyRuntime('<html><body></body></html>');
    expect(injectLivelyRuntime(once)).toBe(once);
    const single = injectLivelyRuntime(`<html><body><script src='/lively-runtime.js'></script></body></html>`);
    expect(single).toBe(`<html><body><script src='/lively-runtime.js'></script></body></html>`);
  });
});
