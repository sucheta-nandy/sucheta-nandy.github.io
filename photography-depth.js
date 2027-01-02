const vertexSource = `
  attribute vec2 aPosition;
  varying vec2 vUV;

  void main() {
    gl_Position = vec4(aPosition, 0.0, 1.0);
    vUV = vec2(aPosition.x + 1.0, 1.0 - aPosition.y) * 0.5;
  }
`;

const fragmentSource = `
  #ifdef GL_FRAGMENT_PRECISION_HIGH
  precision highp float;
  #else
  precision mediump float;
  #endif
  uniform sampler2D uPhoto;
  uniform sampler2D uDepth;
  uniform vec2 uMotion;
  varying vec2 vUV;

  float depthAt(vec2 uv) {
    // Read the high and low bytes of the smoothed depth field.
    return dot(texture2D(uDepth, uv).rg, vec2(256.0, 1.0) / 257.0);
  }

  void main() {
    vec2 uv = vUV;
    if (max(abs(uMotion.x), abs(uMotion.y)) < 0.003) {
      gl_FragColor = texture2D(uPhoto, uv);
      return;
    }

    // Follow a smooth field in short steps so pixels don't jump across silhouettes.
    vec2 stepMotion = uMotion * vec2(0.064, 0.052) / 5.0;
    for (int i = 0; i < 5; i++) {
      vec2 margin = min(uv, 1.0 - uv);
      vec2 edge = smoothstep(vec2(0.0), vec2(0.105), margin);
      uv -= stepMotion * (depthAt(uv) - 0.34) * edge;
    }
    gl_FragColor = texture2D(uPhoto, uv);
  }
`;

function compileShader(gl, type, source) {
  const shader = gl.createShader(type);
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(shader));
  return shader;
}

function makeTexture(gl, unit) {
  const texture = gl.createTexture();
  gl.activeTexture(gl.TEXTURE0 + unit);
  gl.bindTexture(gl.TEXTURE_2D, texture);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);

  return (image) => {
    gl.activeTexture(gl.TEXTURE0 + unit);
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, image);
  };
}

async function loadImage(url) {
  const image = new Image();
  image.src = url;
  await image.decode();
  return image;
}

function fittedTilt(width, height, x, y) {
  const pitch = -5.5 * y;
  const yaw = 6 * x;
  const pitchRadians = pitch * Math.PI / 180;
  const yawRadians = yaw * Math.PI / 180;
  const perspective = Math.max(960, Math.max(width, height) * 2.6);
  const offsetX = 6 * x;
  const offsetY = 5 * y;
  const halfWidth = width / 2;
  const halfHeight = height / 2;
  const edgePadding = Math.hypot(x, y);
  const roomX = Math.max(1, halfWidth - Math.abs(offsetX) - edgePadding);
  const roomY = Math.max(1, halfHeight - Math.abs(offsetY) - edgePadding);
  const sinPitch = Math.sin(pitchRadians);
  const cosPitch = Math.cos(pitchRadians);
  const sinYaw = Math.sin(yawRadians);
  const cosYaw = Math.cos(yawRadians);
  let scale = 1;

  // Reserve space for the nearest projected corner on each axis.
  for (const cornerX of [-halfWidth, halfWidth]) {
    for (const cornerY of [-halfHeight, halfHeight]) {
      const rotatedX = cornerX * cosYaw;
      const rotatedY = cornerY * cosPitch + cornerX * sinYaw * sinPitch;
      const depth = (cornerY * sinPitch - cornerX * sinYaw * cosPitch) / perspective;
      const scaleX = roomX / (Math.abs(rotatedX) + roomX * depth);
      const scaleY = roomY / (Math.abs(rotatedY) + roomY * depth);
      scale = Math.min(scale, scaleX, scaleY);
    }
  }

  return `translate(${offsetX}px, ${offsetY}px) perspective(${perspective}px) rotateX(${pitch}deg) rotateY(${yaw}deg) scale(${scale})`;
}

function createRenderer(canvas) {
  const gl = canvas.getContext('webgl', { alpha: false, antialias: false, depth: false });
  if (!gl) throw new Error('WebGL is unavailable');

  const program = gl.createProgram();
  gl.attachShader(program, compileShader(gl, gl.VERTEX_SHADER, vertexSource));
  gl.attachShader(program, compileShader(gl, gl.FRAGMENT_SHADER, fragmentSource));
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(program));
  gl.useProgram(program);

  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
  const position = gl.getAttribLocation(program, 'aPosition');
  gl.enableVertexAttribArray(position);
  gl.vertexAttribPointer(position, 2, gl.FLOAT, false, 0, 0);

  const uploadPhoto = makeTexture(gl, 0);
  const uploadDepth = makeTexture(gl, 1);
  gl.uniform1i(gl.getUniformLocation(program, 'uPhoto'), 0);
  gl.uniform1i(gl.getUniformLocation(program, 'uDepth'), 1);
  const motionUniform = gl.getUniformLocation(program, 'uMotion');

  return {
    upload(photo, depth) {
      uploadPhoto(photo);
      gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL, gl.NONE);
      uploadDepth(depth);
      gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL, gl.BROWSER_DEFAULT_WEBGL);
    },
    draw(x, y) {
      const width = canvas.clientWidth;
      const height = canvas.clientHeight;
      if (!width || !height) return;
      const pixelRatio = Math.min(window.devicePixelRatio, 1.5, Math.sqrt(1700000 / (width * height)));
      const bufferWidth = Math.round(width * pixelRatio);
      const bufferHeight = Math.round(height * pixelRatio);
      if (canvas.width !== bufferWidth || canvas.height !== bufferHeight) {
        canvas.width = bufferWidth;
        canvas.height = bufferHeight;
      }

      canvas.style.transform = Math.hypot(x, y) < 0.003 ? 'none' : fittedTilt(width, height, x, y);

      gl.viewport(0, 0, bufferWidth, bufferHeight);
      gl.uniform2f(motionUniform, x, y);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    },
  };
}

export function createDepthEffect(canvas, onUnavailable) {
  let enabled = false;
  let strength = 1;
  let source;
  let uploaded;
  let pending;
  let renderer;
  let contextLost = false;
  let animation;
  let previousFrame;
  let x = 0, y = 0, targetX = 0, targetY = 0;

  function hide() {
    if (animation !== undefined) cancelAnimationFrame(animation);
    animation = previousFrame = undefined;
    canvas.hidden = true;
    x = y = targetX = targetY = 0;
  }

  function draw(now) {
    animation = undefined;
    if (canvas.hidden) return;
    const dx = targetX - x;
    const dy = targetY - y;
    const distance = Math.hypot(dx, dy);
    const moving = distance > 0.003;
    const elapsed = previousFrame === undefined ? 1000 / 60 : Math.min(32, now - previousFrame);
    // Keep the easing consistent across refresh rates and cap sudden cursor jumps.
    const fraction = moving ? Math.min(-Math.expm1(-elapsed / 95), elapsed * 0.0055 / distance) : 1;
    x += dx * fraction;
    y += dy * fraction;
    renderer.draw(x * strength, y * strength);
    previousFrame = moving ? now : undefined;
    if (moving) animate();
  }

  function animate() {
    if (!canvas.hidden && animation === undefined) animation = requestAnimationFrame(draw);
  }

  function disable() {
    enabled = false;
    hide();
    onUnavailable();
  }

  async function activate() {
    const requested = source;
    if (!enabled || contextLost || !requested) return;

    try {
      renderer ??= createRenderer(canvas);
      if (uploaded !== requested) {
        if (pending?.source !== requested) {
          const depth = requested.replace(/\.webp$/, '-depth.png?v=smooth-depth');
          pending = { source: requested, images: Promise.all([loadImage(requested), loadImage(depth)]) };
        }
        const [photo, depth] = await pending.images;
        if (!enabled || contextLost || source !== requested) return;
        if (uploaded !== requested) {
          renderer.upload(photo, depth);
          uploaded = requested;
        }
      }
    } catch {
      if (source === requested) disable();
      return;
    }

    if (!canvas.hidden) return;
    canvas.hidden = false;
    renderer.draw(0, 0);
    animate();
  }

  canvas.addEventListener('webglcontextlost', (event) => {
    event.preventDefault();
    contextLost = true;
    renderer = uploaded = undefined;
    hide();
  });
  canvas.addEventListener('webglcontextrestored', () => {
    contextLost = false;
    activate();
  });
  new ResizeObserver(animate).observe(canvas);

  return {
    setPhoto(url, motionStrength) {
      source = url;
      strength = motionStrength;
      hide();
      activate();
    },
    setEnabled(active) {
      if (active === enabled) return;
      enabled = active;
      if (active) activate();
      else hide();
    },
    move(horizontal, vertical) {
      const radius = Math.max(1, Math.hypot(horizontal, vertical));
      targetX = horizontal / radius;
      targetY = vertical / radius;
      animate();
    },
  };
}
