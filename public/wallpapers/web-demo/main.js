'use strict';

(function () {
  var state = createWebDemoState();
  applyWebDemoProperty(state, 'speed', WEB_DEMO_DEFAULT_SPEED);
  applyWebDemoProperty(state, 'accent', WEB_DEMO_DEFAULT_ACCENT);

  function viewportSize() {
    return {
      width: window.innerWidth || document.documentElement.clientWidth || 0,
      height: window.innerHeight || document.documentElement.clientHeight || 0,
    };
  }

  function applyCss() {
    var root = document.documentElement;
    if (!root || !root.style || typeof root.style.setProperty !== 'function') return;
    root.style.setProperty('--web-demo-accent', state.accent);
    root.style.setProperty(
      '--web-demo-duration-a',
      webDemoDurationSeconds(state.speed, WEB_DEMO_BASE_DURATION_A) + 's',
    );
    root.style.setProperty(
      '--web-demo-duration-b',
      webDemoDurationSeconds(state.speed, WEB_DEMO_BASE_DURATION_B) + 's',
    );
    root.style.setProperty('--web-demo-follow-x', state.followX + 'px');
    root.style.setProperty('--web-demo-follow-y', state.followY + 'px');
  }

  function onPointer(x, y) {
    var size = viewportSize();
    moveWebDemoPointer(state, x, y, size.width, size.height);
    applyCss();
  }

  window.livelyPropertyListener = function (name, val) {
    applyWebDemoProperty(state, name, val);
    applyCss();
  };

  window.livelyMouseMove = function (x, y) {
    onPointer(x, y);
  };

  document.addEventListener('pointermove', function (event) {
    onPointer(event.clientX, event.clientY);
  });

  applyCss();

  var raf = window.requestAnimationFrame;
  if (typeof raf === 'function') {
    function tick() {
      tickWebDemoFollow(state);
      applyCss();
      raf(tick);
    }
    raf(tick);
  }
})();
