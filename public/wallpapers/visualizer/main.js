'use strict';

(function () {
  var canvas = document.getElementById('spectrum');
  if (!canvas || typeof canvas.getContext !== 'function') return;
  var ctx = canvas.getContext('2d');
  if (!ctx) return;

  var state = createVisualizerState();
  if (window.matchMedia) {
    var motion = window.matchMedia('(prefers-reduced-motion: reduce)');
    state.reducedMotion = !!(motion && motion.matches);
    if (motion && typeof motion.addEventListener === 'function') {
      motion.addEventListener('change', function (event) {
        state.reducedMotion = !!event.matches;
      });
    }
  }

  var rafId = 0;

  function backingStore() {
    var dpr = window.devicePixelRatio || 1;
    if (dpr > 2) dpr = 2;
    if (dpr < 1) dpr = 1;
    var cssW = canvas.clientWidth || 0;
    var cssH = canvas.clientHeight || 0;
    if (cssW < 1) cssW = 1;
    if (cssH < 1) cssH = 1;
    var width = Math.round(cssW * dpr);
    var height = Math.round(cssH * dpr);
    if (canvas.width !== width) canvas.width = width;
    if (canvas.height !== height) canvas.height = height;
    return { width: width, height: height };
  }

  function draw(now) {
    var size = backingStore();
    var width = size.width;
    var height = size.height;
    var heights = visualizerBarHeights(state, now);
    var count = heights.length;
    var total = count * 2;
    var gap = Math.max(1, Math.round(width / 420));
    var barW = (width - gap * (total + 1)) / total;
    if (barW < 1) barW = 1;
    var midY = height * 0.5;
    var i;
    var h;
    var xLeft;
    var xRight;
    var y;
    var barH;

    ctx.fillStyle = '#05070c';
    ctx.fillRect(0, 0, width, height);
    ctx.fillStyle = state.colour;
    ctx.shadowColor = state.colour;
    ctx.shadowBlur = Math.max(8, width * 0.018);
    for (i = 0; i < count; i++) {
      h = heights[i];
      barH = h * height * 0.46;
      if (barH < 1) barH = 1;
      y = midY - barH;
      xLeft = gap + i * (barW + gap);
      xRight = width - gap - (i + 1) * barW - i * gap;
      ctx.fillRect(xLeft, y, barW, barH * 2);
      ctx.fillRect(xRight, y, barW, barH * 2);
    }
    ctx.shadowBlur = 0;
  }

  function frame(now) {
    rafId = 0;
    if (shouldPauseVisualizer(document.visibilityState)) return;
    draw(now);
    rafId = window.requestAnimationFrame(frame);
  }

  function resume() {
    if (shouldPauseVisualizer(document.visibilityState)) return;
    if (!rafId) rafId = window.requestAnimationFrame(frame);
  }

  document.addEventListener('visibilitychange', function () {
    if (shouldPauseVisualizer(document.visibilityState)) {
      if (rafId) {
        window.cancelAnimationFrame(rafId);
        rafId = 0;
      }
      return;
    }
    resume();
  });

  window.addEventListener('resize', function () {
    backingStore();
  });

  window.livelyPropertyListener = function (name, val) {
    applyVisualizerProperty(state, name, val);
  };

  window.livelyAudioListener = function (bands) {
    applyVisualizerAudio(state, bands, performance.now());
  };

  resume();
})();
