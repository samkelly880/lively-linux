'use strict';

(function () {
  if (window.__livelyLinuxRuntime) return;
  window.__livelyLinuxRuntime = true;

  function isEnvelope(data) {
    return data !== null && typeof data === 'object' && data.lively === 1;
  }

  window.addEventListener('message', function (event) {
    if (event.source !== window.parent) return;
    var data = event.data;
    if (!isEnvelope(data)) return;
    var type = data.type;
    if (type === 'property') {
      var onProperty = window.livelyPropertyListener;
      if (typeof onProperty === 'function') onProperty(data.name, data.value);
      return;
    }
    if (type === 'mouse') {
      var onMouse = window.livelyMouseMove;
      if (typeof onMouse === 'function') onMouse(data.x, data.y);
      return;
    }
    if (type === 'audio') {
      var onAudio = window.livelyAudioListener;
      var bands = data.bands;
      if (typeof onAudio === 'function' && Array.isArray(bands) && bands.length === 128) {
        onAudio(bands);
      }
    }
  });

  var readyPosted = false;
  function postReady() {
    if (readyPosted) return;
    readyPosted = true;
    try {
      parent.postMessage({ lively: 1, type: 'ready' }, '*');
    } catch (error) {}
  }

  if (document.readyState === 'interactive' || document.readyState === 'complete') {
    Promise.resolve().then(postReady);
  } else {
    document.addEventListener('DOMContentLoaded', postReady);
  }
})();
