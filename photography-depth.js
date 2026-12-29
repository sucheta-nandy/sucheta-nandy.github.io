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

      // Tilt the whole fitted photo, including its edges, while keeping it in view.
      const travel = Math.max(Math.abs(x), Math.abs(y));
      const perspective = Math.max(960, Math.max(width, height) * 2.6);
      canvas.style.transform = travel < 0.003 ? 'none' :
        `translate(${6 * x}px, ${5 * y}px) perspective(${perspective}px) rotateX(${-5.5 * y}deg) rotateY(${6 * x}deg) scale(${1 - 0.055 * travel})`;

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
  let animation;
  let x = 0, y = 0, targetX = 0, targetY = 0;

  function hide() {
    canvas.hidden = true;
    x = y = targetX = targetY = 0;
  }

  function draw() {
    animation = undefined;
    if (canvas.hidden) return;
    const moving = Math.abs(targetX - x) > 0.003 || Math.abs(targetY - y) > 0.003;
    x = moving ? x + (targetX - x) * 0.12 : targetX;
    y = moving ? y + (targetY - y) * 0.12 : targetY;
    renderer.draw(x * strength, y * strength);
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
    if (!enabled || !requested) return;

    try {
      renderer ??= createRenderer(canvas);
      if (uploaded !== requested) {
        if (pending?.source !== requested) {
          const depth = requested.replace(/\.webp$/, '-depth.png?v=smooth-depth');
          pending = { source: requested, images: Promise.all([loadImage(requested), loadImage(depth)]) };
        }
        const [photo, depth] = await pending.images;
        if (!enabled || source !== requested) return;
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
    x = 0.66;
    y = -0.26;
    renderer.draw(x * strength, y * strength);
    animate();
  }

  canvas.addEventListener('webglcontextlost', disable);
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
      targetX = Math.max(-1, Math.min(1, horizontal));
      targetY = Math.max(-1, Math.min(1, vertical));
      animate();
    },
  };
}
