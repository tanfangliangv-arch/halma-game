/**
 * High-Performance Instanced WebGL 3D Voxel Renderer.
 * Supports WebGL2 AND WebGL1 (via ANGLE_instanced_arrays) for maximum compatibility across
 * Web, WeChat Mini Game, and Douyin Mini Game runtimes.
 *
 * Renders up to 2,600 beveled 3D cubes (sculpture + flying debris + floating stage accents)
 * in a SINGLE instanced draw call!
 */

import { createBeveledCubeGeometry, createRingGeometry } from './geometry.js';

export const MAX_VOXEL_INSTANCES = 2600;
const FLOATS_PER_INSTANCE = 16; // 4 x vec4

const VOXEL_VS = `
  precision highp float;

  attribute vec3 aPosition;
  attribute vec3 aNormal;

  // Per-instance attributes (4 x vec4)
  attribute vec4 aInstPosScale;   // xyz = world pos, w = uniform scale
  attribute vec4 aInstRotSquash;  // xyz = euler angles (rad), w = squashY (volume-preserving)
  attribute vec4 aInstColorEmiss; // rgb = base color, a = emissive boost (0..2)
  attribute vec4 aInstGlowAlpha;  // rgb = rim/glow tint, a = alpha / depthScaleZ

  uniform mat4 uViewProj;
  uniform vec3 uCameraPos;

  varying vec3 vNormal;
  varying vec3 vWorldPos;
  varying vec3 vColor;
  varying vec3 vGlow;
  varying float vEmissive;
  varying float vAlpha;

  mat3 eulerMat(vec3 r) {
    float cx = cos(r.x), sx = sin(r.x);
    float cy = cos(r.y), sy = sin(r.y);
    float cz = cos(r.z), sz = sin(r.z);
    // Z * Y * X
    return mat3(
      cy * cz,                    cy * sz,                   -sy,
      sx * sy * cz - cx * sz,     sx * sy * sz + cx * cz,    sx * cy,
      cx * sy * cz + sx * sz,     cx * sy * sz - sx * cz,    cx * cy
    );
  }

  void main() {
    float scale = aInstPosScale.w;
    float squashY = aInstRotSquash.w;
    float invSq = 1.0 / sqrt(max(0.25, squashY));

    // Apply volume-preserving squash & stretch
    vec3 localPos = aPosition * vec3(scale * invSq, scale * squashY, scale * invSq);
    vec3 localNorm = normalize(aNormal / vec3(invSq, squashY, invSq));

    mat3 rot = eulerMat(aInstRotSquash.xyz);
    vec3 worldPos = aInstPosScale.xyz + rot * localPos;
    vec3 worldNorm = normalize(rot * localNorm);

    vWorldPos = worldPos;
    vNormal = worldNorm;
    vColor = aInstColorEmiss.rgb;
    vEmissive = aInstColorEmiss.a;
    vGlow = aInstGlowAlpha.rgb;
    vAlpha = aInstGlowAlpha.a;

    gl_Position = uViewProj * vec4(worldPos, 1.0);
  }
`;

const VOXEL_FS = `
  precision highp float;

  uniform vec3 uCameraPos;
  uniform float uFloorY;
  uniform vec3 uFlashPos;
  uniform vec3 uFlashColor;
  uniform float uFlashIntensity;

  varying vec3 vNormal;
  varying vec3 vWorldPos;
  varying vec3 vColor;
  varying vec3 vGlow;
  varying float vEmissive;
  varying float vAlpha;

  void main() {
    vec3 N = normalize(vNormal);
    vec3 V = normalize(uCameraPos - vWorldPos);

    // 3-point tactile studio lighting
    vec3 keyDir = normalize(vec3(0.45, 0.72, 0.65));
    vec3 rimDir = normalize(vec3(-0.68, 0.42, -0.52));
    vec3 fillDir = normalize(vec3(-0.35, -0.45, 0.80));

    float keyDiff = max(dot(N, keyDir), 0.0);
    float rimDiff = max(dot(N, rimDir), 0.0);
    float fillDiff = max(dot(N, fillDir), 0.0);

    // Blinn-Phong glossy ceramic specular
    vec3 H = normalize(keyDir + V);
    float spec = pow(max(dot(N, H), 0.0), 42.0) * 0.48;

    // Soft Fresnel edge glow for toy-block depth
    float fresnel = pow(1.0 - max(dot(N, V), 0.0), 3.0);

    // Hemisphere ambient + subtle ground AO near stage floor
    float hemi = N.y * 0.5 + 0.5;
    vec3 ambient = mix(vec3(0.24, 0.25, 0.36), vec3(0.56, 0.60, 0.72), hemi);
    float floorDist = max(0.0, vWorldPos.y - uFloorY);
    float floorAO = mix(0.76, 1.0, clamp(floorDist * 0.42, 0.0, 1.0));

    vec3 lit = vColor * (ambient * 0.82 + keyDiff * vec3(1.05, 1.02, 0.96) * 0.78 + fillDiff * vec3(0.32, 0.42, 0.58) * 0.32);
    lit += rimDiff * vGlow * 0.24;
    lit += vec3(1.0, 0.98, 0.96) * spec;
    lit += vGlow * fresnel * (0.20 + vEmissive * 0.55);

    // Dynamic explosion point light illuminates nearby remaining voxels
    if (uFlashIntensity > 0.01) {
      vec3 toLight = uFlashPos - vWorldPos;
      float dist = length(toLight);
      float atten = uFlashIntensity / (1.0 + dist * dist * 0.032);
      float pDiff = max(dot(N, normalize(toLight)), 0.15);
      lit += uFlashColor * atten * pDiff * 1.15;
    }

    lit *= floorAO;

    // Emissive flash (hover highlight / hint beacon / pre-detonation white-hot pulse)
    if (vEmissive > 0.001) {
      lit = mix(lit, mix(vGlow, vec3(1.0), clamp(vEmissive * 0.5, 0.0, 0.85)), clamp(vEmissive * 0.65, 0.0, 0.92));
      lit += vGlow * vEmissive * 0.28;
    }

    // Gentle ACES-like highlight roll-off so bright bursts stay luscious instead of clipping flat
    lit = lit / (lit + vec3(0.22)) * 1.18;

    gl_FragColor = vec4(lit, vAlpha);
  }
`;

const RING_VS = `
  precision highp float;
  attribute vec3 aPosition;
  attribute vec2 aUv;

  uniform mat4 uViewProj;
  uniform vec3 uCenter;
  uniform float uRadius;

  varying vec2 vUv;

  void main() {
    vUv = aUv;
    vec3 world = uCenter + vec3(aPosition.x * uRadius, aPosition.y * uRadius, aPosition.z);
    gl_Position = uViewProj * vec4(world, 1.0);
  }
`;

const RING_FS = `
  precision highp float;
  uniform vec3 uColor;
  uniform float uAlpha;
  varying vec2 vUv;

  void main() {
    // Soft luminous ring profile
    float edge = sin(vUv.y * 3.14159265);
    float core = pow(edge, 1.6);
    gl_FragColor = vec4(uColor * (1.2 + core * 0.6), core * uAlpha);
  }
`;

function compileShader(gl, type, src) {
  const sh = gl.createShader(type);
  gl.shaderSource(sh, src);
  gl.compileShader(sh);
  if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
    const info = gl.getShaderInfoLog(sh);
    gl.deleteShader(sh);
    throw new Error(`WebGL shader error: ${info}`);
  }
  return sh;
}

function createProgram(gl, vsSrc, fsSrc) {
  const vs = compileShader(gl, gl.VERTEX_SHADER, vsSrc);
  const fs = compileShader(gl, gl.FRAGMENT_SHADER, fsSrc);
  const prog = gl.createProgram();
  gl.attachShader(prog, vs);
  gl.attachShader(prog, fs);
  gl.linkProgram(prog);
  if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
    const info = gl.getProgramInfoLog(prog);
    gl.deleteProgram(prog);
    throw new Error(`WebGL link error: ${info}`);
  }
  gl.deleteShader(vs);
  gl.deleteShader(fs);
  return prog;
}

export class InstancedVoxelRenderer {
  constructor(canvas) {
    this.canvas = canvas;
    const opts = {
      antialias: true,
      alpha: true,
      depth: true,
      powerPreference: 'high-performance',
      preserveDrawingBuffer: false,
    };

    this.gl = canvas.getContext('webgl2', opts);
    this.isWebGL2 = Boolean(this.gl);
    if (!this.gl) {
      this.gl =
        canvas.getContext('webgl', opts) || canvas.getContext('experimental-webgl', opts);
    }
    if (!this.gl) {
      throw new Error('WebGL unavailable on this device');
    }

    const gl = this.gl;
    if (!this.isWebGL2) {
      this.instExt = gl.getExtension('ANGLE_instanced_arrays');
      if (!this.instExt) {
        throw new Error('WebGL instancing extension unavailable');
      }
    }

    this.instanceData = new Float32Array(MAX_VOXEL_INSTANCES * FLOATS_PER_INSTANCE);
    this.instanceCount = 0;

    this._initPrograms();
    this._initBuffers();

    gl.enable(gl.DEPTH_TEST);
    gl.depthFunc(gl.LEQUAL);
    gl.enable(gl.CULL_FACE);
    gl.cullFace(gl.BACK);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
  }

  _initPrograms() {
    const gl = this.gl;
    this.voxelProg = createProgram(gl, VOXEL_VS, VOXEL_FS);
    this.voxelLoc = {
      aPosition: gl.getAttribLocation(this.voxelProg, 'aPosition'),
      aNormal: gl.getAttribLocation(this.voxelProg, 'aNormal'),
      aInstPosScale: gl.getAttribLocation(this.voxelProg, 'aInstPosScale'),
      aInstRotSquash: gl.getAttribLocation(this.voxelProg, 'aInstRotSquash'),
      aInstColorEmiss: gl.getAttribLocation(this.voxelProg, 'aInstColorEmiss'),
      aInstGlowAlpha: gl.getAttribLocation(this.voxelProg, 'aInstGlowAlpha'),
      uViewProj: gl.getUniformLocation(this.voxelProg, 'uViewProj'),
      uCameraPos: gl.getUniformLocation(this.voxelProg, 'uCameraPos'),
      uFloorY: gl.getUniformLocation(this.voxelProg, 'uFloorY'),
      uFlashPos: gl.getUniformLocation(this.voxelProg, 'uFlashPos'),
      uFlashColor: gl.getUniformLocation(this.voxelProg, 'uFlashColor'),
      uFlashIntensity: gl.getUniformLocation(this.voxelProg, 'uFlashIntensity'),
    };

    this.ringProg = createProgram(gl, RING_VS, RING_FS);
    this.ringLoc = {
      aPosition: gl.getAttribLocation(this.ringProg, 'aPosition'),
      aUv: gl.getAttribLocation(this.ringProg, 'aUv'),
      uViewProj: gl.getUniformLocation(this.ringProg, 'uViewProj'),
      uCenter: gl.getUniformLocation(this.ringProg, 'uCenter'),
      uRadius: gl.getUniformLocation(this.ringProg, 'uRadius'),
      uColor: gl.getUniformLocation(this.ringProg, 'uColor'),
      uAlpha: gl.getUniformLocation(this.ringProg, 'uAlpha'),
    };
  }

  _initBuffers() {
    const gl = this.gl;

    // Beveled cube mesh
    const cube = createBeveledCubeGeometry(0.482, 0.082);
    this.cubeIndexCount = cube.indices.length;

    this.cubePosBuf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, this.cubePosBuf);
    gl.bufferData(gl.ARRAY_BUFFER, cube.positions, gl.STATIC_DRAW);

    this.cubeNormBuf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, this.cubeNormBuf);
    gl.bufferData(gl.ARRAY_BUFFER, cube.normals, gl.STATIC_DRAW);

    this.cubeIdxBuf = gl.createBuffer();
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, this.cubeIdxBuf);
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, cube.indices, gl.STATIC_DRAW);

    // Dynamic instance buffer (updated once per frame with subData)
    this.instBuf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, this.instBuf);
    gl.bufferData(gl.ARRAY_BUFFER, this.instanceData.byteLength, gl.DYNAMIC_DRAW);

    // Shockwave ring mesh
    const ring = createRingGeometry(44, 0.74, 1.0);
    this.ringIndexCount = ring.indices.length;

    this.ringPosBuf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, this.ringPosBuf);
    gl.bufferData(gl.ARRAY_BUFFER, ring.positions, gl.STATIC_DRAW);

    this.ringUvBuf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, this.ringUvBuf);
    gl.bufferData(gl.ARRAY_BUFFER, ring.uvs, gl.STATIC_DRAW);

    this.ringIdxBuf = gl.createBuffer();
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, this.ringIdxBuf);
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, ring.indices, gl.STATIC_DRAW);
  }

  _setDivisor(loc, divisor) {
    if (this.isWebGL2) {
      this.gl.vertexAttribDivisor(loc, divisor);
    } else {
      this.instExt.vertexAttribDivisorANGLE(loc, divisor);
    }
  }

  _drawElementsInstanced(mode, count, type, offset, instanceCount) {
    if (this.isWebGL2) {
      this.gl.drawElementsInstanced(mode, count, type, offset, instanceCount);
    } else {
      this.instExt.drawElementsInstancedANGLE(mode, count, type, offset, instanceCount);
    }
  }

  resize(width, height, dpr = 1) {
    const pixelW = Math.max(1, Math.round(width * dpr));
    const pixelH = Math.max(1, Math.round(height * dpr));
    if (this.canvas.width !== pixelW || this.canvas.height !== pixelH) {
      this.canvas.width = pixelW;
      this.canvas.height = pixelH;
    }
    this.gl.viewport(0, 0, pixelW, pixelH);
  }

  beginFrame() {
    this.instanceCount = 0;
  }

  /**
   * Push one 3D beveled voxel cube into the pre-allocated instance buffer (zero GC!).
   */
  pushVoxel(
    x,
    y,
    z,
    scale,
    rotX,
    rotY,
    rotZ,
    squashY,
    r,
    g,
    b,
    emissive,
    glowR,
    glowG,
    glowB,
    alpha = 1.0
  ) {
    if (this.instanceCount >= MAX_VOXEL_INSTANCES) return;
    const o = this.instanceCount * FLOATS_PER_INSTANCE;
    const d = this.instanceData;
    d[o] = x;
    d[o + 1] = y;
    d[o + 2] = z;
    d[o + 3] = scale;
    d[o + 4] = rotX;
    d[o + 5] = rotY;
    d[o + 6] = rotZ;
    d[o + 7] = squashY;
    d[o + 8] = r;
    d[o + 9] = g;
    d[o + 10] = b;
    d[o + 11] = emissive;
    d[o + 12] = glowR;
    d[o + 13] = glowG;
    d[o + 14] = glowB;
    d[o + 15] = alpha;
    this.instanceCount++;
  }

  renderFrame({ viewProj, cameraPos, floorY, flash, shockwaves }) {
    const gl = this.gl;

    // Transparent clear so CSS/studio radial backdrop shines through seamlessly
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);

    if (this.instanceCount > 0) {
      gl.useProgram(this.voxelProg);
      gl.enable(gl.DEPTH_TEST);
      gl.depthMask(true);
      gl.enable(gl.CULL_FACE);
      gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);

      const loc = this.voxelLoc;
      gl.uniformMatrix4fv(loc.uViewProj, false, viewProj);
      gl.uniform3f(loc.uCameraPos, cameraPos[0], cameraPos[1], cameraPos[2]);
      gl.uniform1f(loc.uFloorY, floorY);
      gl.uniform3f(loc.uFlashPos, flash.x, flash.y, flash.z);
      gl.uniform3f(loc.uFlashColor, flash.r, flash.g, flash.b);
      gl.uniform1f(loc.uFlashIntensity, flash.intensity);

      // Per-vertex attributes
      gl.bindBuffer(gl.ARRAY_BUFFER, this.cubePosBuf);
      gl.enableVertexAttribArray(loc.aPosition);
      gl.vertexAttribPointer(loc.aPosition, 3, gl.FLOAT, false, 0, 0);
      this._setDivisor(loc.aPosition, 0);

      gl.bindBuffer(gl.ARRAY_BUFFER, this.cubeNormBuf);
      gl.enableVertexAttribArray(loc.aNormal);
      gl.vertexAttribPointer(loc.aNormal, 3, gl.FLOAT, false, 0, 0);
      this._setDivisor(loc.aNormal, 0);

      // Upload only the active slice of instance data
      gl.bindBuffer(gl.ARRAY_BUFFER, this.instBuf);
      gl.bufferSubData(
        gl.ARRAY_BUFFER,
        0,
        this.instanceData.subarray(0, this.instanceCount * FLOATS_PER_INSTANCE)
      );

      const stride = FLOATS_PER_INSTANCE * 4;
      gl.enableVertexAttribArray(loc.aInstPosScale);
      gl.vertexAttribPointer(loc.aInstPosScale, 4, gl.FLOAT, false, stride, 0);
      this._setDivisor(loc.aInstPosScale, 1);

      gl.enableVertexAttribArray(loc.aInstRotSquash);
      gl.vertexAttribPointer(loc.aInstRotSquash, 4, gl.FLOAT, false, stride, 16);
      this._setDivisor(loc.aInstRotSquash, 1);

      gl.enableVertexAttribArray(loc.aInstColorEmiss);
      gl.vertexAttribPointer(loc.aInstColorEmiss, 4, gl.FLOAT, false, stride, 32);
      this._setDivisor(loc.aInstColorEmiss, 1);

      gl.enableVertexAttribArray(loc.aInstGlowAlpha);
      gl.vertexAttribPointer(loc.aInstGlowAlpha, 4, gl.FLOAT, false, stride, 48);
      this._setDivisor(loc.aInstGlowAlpha, 1);

      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, this.cubeIdxBuf);
      this._drawElementsInstanced(
        gl.TRIANGLES,
        this.cubeIndexCount,
        gl.UNSIGNED_SHORT,
        0,
        this.instanceCount
      );

      // Clean divisors before switching shaders
      this._setDivisor(loc.aInstPosScale, 0);
      this._setDivisor(loc.aInstRotSquash, 0);
      this._setDivisor(loc.aInstColorEmiss, 0);
      this._setDivisor(loc.aInstGlowAlpha, 0);
      gl.disableVertexAttribArray(loc.aInstPosScale);
      gl.disableVertexAttribArray(loc.aInstRotSquash);
      gl.disableVertexAttribArray(loc.aInstColorEmiss);
      gl.disableVertexAttribArray(loc.aInstGlowAlpha);
    }

    // Additive 3D shockwave rings
    if (shockwaves && shockwaves.length > 0) {
      gl.useProgram(this.ringProg);
      gl.disable(gl.CULL_FACE);
      gl.depthMask(false);
      gl.blendFunc(gl.SRC_ALPHA, gl.ONE);

      const rLoc = this.ringLoc;
      gl.uniformMatrix4fv(rLoc.uViewProj, false, viewProj);

      gl.bindBuffer(gl.ARRAY_BUFFER, this.ringPosBuf);
      gl.enableVertexAttribArray(rLoc.aPosition);
      gl.vertexAttribPointer(rLoc.aPosition, 3, gl.FLOAT, false, 0, 0);

      gl.bindBuffer(gl.ARRAY_BUFFER, this.ringUvBuf);
      gl.enableVertexAttribArray(rLoc.aUv);
      gl.vertexAttribPointer(rLoc.aUv, 2, gl.FLOAT, false, 0, 0);

      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, this.ringIdxBuf);

      for (let i = 0; i < shockwaves.length; i++) {
        const sw = shockwaves[i];
        gl.uniform3f(rLoc.uCenter, sw.x, sw.y, sw.z);
        gl.uniform1f(rLoc.uRadius, sw.radius);
        gl.uniform3f(rLoc.uColor, sw.r, sw.g, sw.b);
        gl.uniform1f(rLoc.uAlpha, sw.alpha);
        gl.drawElements(gl.TRIANGLES, this.ringIndexCount, gl.UNSIGNED_SHORT, 0);
      }

      gl.depthMask(true);
      gl.enable(gl.CULL_FACE);
      gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
    }
  }
}
