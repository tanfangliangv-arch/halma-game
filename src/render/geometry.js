/**
 * Procedural 3D Geometry Generators:
 * - Chamfered / Beveled 3D Voxel Cube (catches crisp studio specular rim lights!)
 * - 3D Glowing Shockwave Ring
 */

/**
 * Generates a chamfered (beveled) unit cube centered at origin with half-extent `h = 0.485`
 * and bevel width `b = 0.085`. Each face & bevel facet has crisp flat normals for a glossy,
 * tactile toy-block / vinyl-art look.
 */
export function createBeveledCubeGeometry(half = 0.482, bevel = 0.082) {
  const positions = [];
  const normals = [];
  const indices = [];

  const inner = half - bevel;

  function addQuad(a, b, c, d, nx, ny, nz) {
    const base = positions.length / 3;
    const len = Math.hypot(nx, ny, nz) || 1;
    const fnx = nx / len, fny = ny / len, fnz = nz / len;
    positions.push(...a, ...b, ...c, ...d);
    for (let i = 0; i < 4; i++) normals.push(fnx, fny, fnz);
    indices.push(base, base + 1, base + 2, base, base + 2, base + 3);
  }

  function addTri(a, b, c, nx, ny, nz) {
    const base = positions.length / 3;
    const len = Math.hypot(nx, ny, nz) || 1;
    const fnx = nx / len, fny = ny / len, fnz = nz / len;
    positions.push(...a, ...b, ...c);
    for (let i = 0; i < 3; i++) normals.push(fnx, fny, fnz);
    indices.push(base, base + 1, base + 2);
  }

  // 6 Main flat faces
  // +Z (front)
  addQuad(
    [-inner, -inner, half],
    [inner, -inner, half],
    [inner, inner, half],
    [-inner, inner, half],
    0, 0, 1
  );
  // -Z (back)
  addQuad(
    [inner, -inner, -half],
    [-inner, -inner, -half],
    [-inner, inner, -half],
    [inner, inner, -half],
    0, 0, -1
  );
  // +Y (top)
  addQuad(
    [-inner, half, inner],
    [inner, half, inner],
    [inner, half, -inner],
    [-inner, half, -inner],
    0, 1, 0
  );
  // -Y (bottom)
  addQuad(
    [-inner, -half, -inner],
    [inner, -half, -inner],
    [inner, -half, inner],
    [-inner, -half, inner],
    0, -1, 0
  );
  // +X (right)
  addQuad(
    [half, -inner, inner],
    [half, -inner, -inner],
    [half, inner, -inner],
    [half, inner, inner],
    1, 0, 0
  );
  // -X (left)
  addQuad(
    [-half, -inner, -inner],
    [-half, -inner, inner],
    [-half, inner, inner],
    [-half, inner, -inner],
    -1, 0, 0
  );

  // 12 Beveled edge strips (connecting adjacent faces at 45 degrees)
  // Front-Top (+Z, +Y)
  addQuad(
    [-inner, inner, half],
    [inner, inner, half],
    [inner, half, inner],
    [-inner, half, inner],
    0, 1, 1
  );
  // Front-Bottom (+Z, -Y)
  addQuad(
    [-inner, -half, inner],
    [inner, -half, inner],
    [inner, -inner, half],
    [-inner, -inner, half],
    0, -1, 1
  );
  // Front-Right (+Z, +X)
  addQuad(
    [inner, -inner, half],
    [half, -inner, inner],
    [half, inner, inner],
    [inner, inner, half],
    1, 0, 1
  );
  // Front-Left (+Z, -X)
  addQuad(
    [-half, -inner, inner],
    [-inner, -inner, half],
    [-inner, inner, half],
    [-half, inner, inner],
    -1, 0, 1
  );

  // Back-Top (-Z, +Y)
  addQuad(
    [inner, inner, -half],
    [-inner, inner, -half],
    [-inner, half, -inner],
    [inner, half, -inner],
    0, 1, -1
  );
  // Back-Bottom (-Z, -Y)
  addQuad(
    [inner, -half, -inner],
    [-inner, -half, -inner],
    [-inner, -inner, -half],
    [inner, -inner, -half],
    0, -1, -1
  );
  // Back-Right (-Z, +X)
  addQuad(
    [half, -inner, -inner],
    [inner, -inner, -half],
    [inner, inner, -half],
    [half, inner, -inner],
    1, 0, -1
  );
  // Back-Left (-Z, -X)
  addQuad(
    [-inner, -inner, -half],
    [-half, -inner, -inner],
    [-half, inner, -inner],
    [-inner, inner, -half],
    -1, 0, -1
  );

  // Top-Right (+Y, +X)
  addQuad(
    [inner, half, inner],
    [half, inner, inner],
    [half, inner, -inner],
    [inner, half, -inner],
    1, 1, 0
  );
  // Top-Left (+Y, -X)
  addQuad(
    [-half, inner, inner],
    [-inner, half, inner],
    [-inner, half, -inner],
    [-half, inner, -inner],
    -1, 1, 0
  );
  // Bottom-Right (-Y, +X)
  addQuad(
    [half, -inner, inner],
    [inner, -half, inner],
    [inner, -half, -inner],
    [half, -inner, -inner],
    1, -1, 0
  );
  // Bottom-Left (-Y, -X)
  addQuad(
    [-inner, -half, inner],
    [-half, -inner, inner],
    [-half, -inner, -inner],
    [-inner, -half, -inner],
    -1, -1, 0
  );

  // 8 Triangular chamfered corners
  const signs = [-1, 1];
  for (const sx of signs) {
    for (const sy of signs) {
      for (const sz of signs) {
        const px = [sx * half, sy * inner, sz * inner];
        const py = [sx * inner, sy * half, sz * inner];
        const pz = [sx * inner, sy * inner, sz * half];
        // Maintain outward CCW winding based on parity of sx*sy*sz
        if (sx * sy * sz > 0) {
          addTri(px, py, pz, sx, sy, sz);
        } else {
          addTri(px, pz, py, sx, sy, sz);
        }
      }
    }
  }

  return {
    positions: new Float32Array(positions),
    normals: new Float32Array(normals),
    indices: new Uint16Array(indices),
  };
}

/**
 * Generates a flat luminous ring mesh in the XY plane for 3D shockwave blasts.
 */
export function createRingGeometry(segments = 40, innerR = 0.72, outerR = 1.0) {
  const positions = [];
  const uvs = [];
  const indices = [];

  for (let i = 0; i <= segments; i++) {
    const theta = (i / segments) * Math.PI * 2;
    const c = Math.cos(theta);
    const s = Math.sin(theta);
    positions.push(c * innerR, s * innerR, 0);
    uvs.push(i / segments, 0);
    positions.push(c * outerR, s * outerR, 0);
    uvs.push(i / segments, 1);
  }

  for (let i = 0; i < segments; i++) {
    const base = i * 2;
    indices.push(base, base + 1, base + 2, base + 1, base + 3, base + 2);
  }

  return {
    positions: new Float32Array(positions),
    uvs: new Float32Array(uvs),
    indices: new Uint16Array(indices),
  };
}
