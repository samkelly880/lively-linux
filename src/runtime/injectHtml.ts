const RUNTIME_SRC_DOUBLE = 'src="/lively-runtime.js"';
const RUNTIME_SRC_SINGLE = "src='/lively-runtime.js'";
export const LIVELY_RUNTIME_SCRIPT = '<script src="/lively-runtime.js"></script>';

function lastIndexIgnoreCase(haystack: string, needle: string): number {
  return haystack.toLowerCase().lastIndexOf(needle.toLowerCase());
}

function insertBefore(html: string, index: number, insertion: string): string {
  return html.slice(0, index) + insertion + html.slice(index);
}

export function injectLivelyRuntime(html: string): string {
  if (html.includes(RUNTIME_SRC_DOUBLE) || html.includes(RUNTIME_SRC_SINGLE)) {
    return html;
  }

  const bodyClose = lastIndexIgnoreCase(html, '</body>');
  if (bodyClose !== -1) {
    return insertBefore(html, bodyClose, LIVELY_RUNTIME_SCRIPT);
  }

  const headClose = lastIndexIgnoreCase(html, '</head>');
  if (headClose !== -1) {
    return insertBefore(html, headClose, LIVELY_RUNTIME_SCRIPT);
  }

  return LIVELY_RUNTIME_SCRIPT + html;
}
