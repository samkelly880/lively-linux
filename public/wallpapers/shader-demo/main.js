const canvas = document.getElementById('gl');
const fallback = document.querySelector('.fallback');
const gl = canvas.getContext('webgl');

if (!gl) {
  canvas.remove();
  fallback.hidden = false;
} else {
  const vsSource = [
    'attribute vec2 aPos;',
    'void main() {',
    '  gl_Position = vec4(aPos, 0.0, 1.0);',
    '}',
  ].join('\n');
  const fsSource = [
    'precision mediump float;',
    'uniform float uTime;',
    'uniform vec2 uRes;',
    'void main() {',
    '  vec2 uv = gl_FragCoord.xy / uRes;',
    '  float pulse = 0.5 + 0.5 * sin(uTime);',
    '  vec3 color = mix(vec3(0.25, 0.08, 0.45), vec3(0.72, 0.35, 1.0), pulse);',
    '  color += 0.12 * sin(uv.x * 8.0 + uTime);',
    '  gl_FragColor = vec4(color, 1.0);',
    '}',
  ].join('\n');

  function compile(type, source) {
    const shader = gl.createShader(type);
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    return shader;
  }

  const program = gl.createProgram();
  gl.attachShader(program, compile(gl.VERTEX_SHADER, vsSource));
  gl.attachShader(program, compile(gl.FRAGMENT_SHADER, fsSource));
  gl.linkProgram(program);
  gl.useProgram(program);

  const buffer = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
  const loc = gl.getAttribLocation(program, 'aPos');
  const timeLoc = gl.getUniformLocation(program, 'uTime');
  const resLoc = gl.getUniformLocation(program, 'uRes');

  function bindScene() {
    gl.useProgram(program);
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    gl.enableVertexAttribArray(loc);
    gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
  }

  bindScene();

  function resize() {
    const width = canvas.clientWidth;
    const height = canvas.clientHeight;
    if (canvas.width !== width || canvas.height !== height) {
      canvas.width = width;
      canvas.height = height;
      bindScene();
    }
    gl.viewport(0, 0, canvas.width, canvas.height);
    gl.uniform2f(resLoc, canvas.width, canvas.height);
  }

  function frame(now) {
    resize();
    gl.uniform1f(timeLoc, now * 0.001);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    requestAnimationFrame(frame);
  }

  requestAnimationFrame(frame);
}
