const canvas = document.getElementById('stage');
const ctx = canvas.getContext('2d');

function resize() {
  canvas.width = canvas.clientWidth;
  canvas.height = canvas.clientHeight;
}

function frame(now) {
  resize();
  const t = now * 0.0004;
  const { width, height } = canvas;
  ctx.fillStyle = '#1a1208';
  ctx.fillRect(0, 0, width, height);
  for (let i = 0; i < 6; i += 1) {
    const x = ((t * 80 + i * 90) % (width + 120)) - 60;
    ctx.fillStyle = `hsla(${32 + i * 8}, 80%, ${40 + i * 4}%, 0.55)`;
    ctx.fillRect(x, height * 0.2, 48, height * 0.6);
  }
  requestAnimationFrame(frame);
}

requestAnimationFrame(frame);
