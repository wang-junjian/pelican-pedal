import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { PALETTE } from "./config";

const _m = new THREE.Matrix4();
const _q = new THREE.Quaternion();
const _e = new THREE.Euler();
const _p = new THREE.Vector3();
const _s = new THREE.Vector3();

export function tintPart(
  source: THREE.BufferGeometry,
  color: number,
  x = 0,
  y = 0,
  z = 0,
  sx = 1,
  sy = 1,
  sz = 1,
  rx = 0,
  ry = 0,
  rz = 0,
): THREE.BufferGeometry {
  const g = source.index ? source.toNonIndexed() : source.clone();
  source.dispose();
  for (const key of Object.keys(g.attributes)) {
    if (key !== "position" && key !== "normal") g.deleteAttribute(key);
  }
  _p.set(x, y, z);
  _e.set(rx, ry, rz);
  _q.setFromEuler(_e);
  _s.set(sx, sy, sz);
  _m.compose(_p, _q, _s);
  g.applyMatrix4(_m);
  const c = new THREE.Color(color);
  const count = g.attributes.position.count;
  const colors = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) {
    colors[i * 3] = c.r;
    colors[i * 3 + 1] = c.g;
    colors[i * 3 + 2] = c.b;
  }
  g.setAttribute("color", new THREE.BufferAttribute(colors, 3));
  return g;
}

export function mergeParts(parts: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const merged = mergeGeometries(parts, false);
  for (const p of parts) p.dispose();
  if (!merged) throw new Error("mergeParts failed: incompatible geometry attributes");
  merged.computeBoundingSphere();
  return merged;
}

export function boxPart(w: number, h: number, d: number, color: number, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0): THREE.BufferGeometry {
  return tintPart(new THREE.BoxGeometry(w, h, d), color, x, y, z, 1, 1, 1, rx, ry, rz);
}

export function cylPart(rt: number, rb: number, h: number, color: number, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, seg = 12): THREE.BufferGeometry {
  return tintPart(new THREE.CylinderGeometry(rt, rb, h, seg), color, x, y, z, 1, 1, 1, rx, ry, rz);
}

export function sphPart(r: number, color: number, x = 0, y = 0, z = 0, sx = 1, sy = 1, sz = 1): THREE.BufferGeometry {
  return tintPart(new THREE.SphereGeometry(r, 14, 10), color, x, y, z, sx, sy, sz);
}

export function conePart(r: number, h: number, color: number, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, seg = 10): THREE.BufferGeometry {
  return tintPart(new THREE.ConeGeometry(r, h, seg), color, x, y, z, 1, 1, 1, rx, ry, rz);
}

/** Prism roof along X width; ridge runs along Z. */
export function roofPart(w: number, h: number, d: number, color: number, y: number): THREE.BufferGeometry {
  const hw = w / 2, hd = d / 2;
  const pos = new Float32Array([
    // Front gable (normal -Z) and back gable (normal +Z)
    -hw, 0, -hd, 0, h, -hd, hw, 0, -hd,
    -hw, 0, hd, hw, 0, hd, 0, h, hd,
    // Left roof slope (outward -X,+Y)
    -hw, 0, -hd, -hw, 0, hd, 0, h, hd,
    -hw, 0, -hd, 0, h, hd, 0, h, -hd,
    // Right roof slope (outward +X,+Y)
    hw, 0, -hd, 0, h, -hd, 0, h, hd,
    hw, 0, -hd, 0, h, hd, hw, 0, hd,
    // Bottom quad (normal -Y)
    -hw, 0, -hd, hw, 0, -hd, hw, 0, hd,
    -hw, 0, -hd, hw, 0, hd, -hw, 0, hd,
  ]);
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.BufferAttribute(pos, 3));
  g.computeVertexNormals();
  return tintPart(g, color, 0, y, 0);
}

/** Smooth tapered elliptical bill along -Z. sections are [z, centerY, radiusX, radiusY]. */
export function billPart(sections: Array<[number, number, number, number]>, color: number): THREE.BufferGeometry {
  const radial = 16;
  const positions: number[] = [];
  const normals: number[] = [];
  const indices: number[] = [];
  for (let s = 0; s < sections.length; s++) {
    const [z, cy, rx, ry] = sections[s];
    for (let i = 0; i < radial; i++) {
      const a = (i / radial) * Math.PI * 2;
      positions.push(Math.cos(a) * rx, cy + Math.sin(a) * ry, z);
      normals.push(0, 0, 0);
    }
  }
  for (let s = 0; s < sections.length - 1; s++) {
    for (let i = 0; i < radial; i++) {
      const a = s * radial + i, b = s * radial + (i + 1) % radial;
      const c = (s + 1) * radial + (i + 1) % radial, d = (s + 1) * radial + i;
      indices.push(a, d, b, b, d, c);
    }
  }
  // End cap at tip.
  const lastStart = (sections.length - 1) * radial;
  const tipIdx = positions.length / 3;
  positions.push(0, sections[sections.length - 1][1], sections[sections.length - 1][0] - 0.02);
  normals.push(0, 0, -1);
  for (let i = 0; i < radial; i++) indices.push(lastStart + i, tipIdx, lastStart + (i + 1) % radial);
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  g.setAttribute("normal", new THREE.Float32BufferAttribute(normals, 3));
  g.setIndex(indices);
  const nonIndexed = g.toNonIndexed();
  g.dispose();
  nonIndexed.computeVertexNormals();
  return tintPart(nonIndexed, color);
}

export function createFishGeometry(): THREE.BufferGeometry {
  return mergeParts([
    sphPart(0.34, 0xf4fbff, 0, 0, 0, 0.72, 0.68, 1.35),
    conePart(0.26, 0.44, 0xffb36b, 0, 0, 0.62, Math.PI / 2, 0, 0, 4),
    conePart(0.11, 0.3, 0xff9d58, 0, 0.24, 0.02, -0.5, 0, 0, 4),
    sphPart(0.045, PALETTE.navy, -0.2, 0.08, -0.27, 1, 1, 1),
    sphPart(0.045, PALETTE.navy, 0.2, 0.08, -0.27, 1, 1, 1),
  ]);
}

export function createBarrierGeometry(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  parts.push(boxPart(2.9, 0.5, 0.22, PALETTE.cream, 0, 0.92, 0));
  for (let i = -3; i <= 3; i++) {
    parts.push(boxPart(0.26, 0.52, 0.25, PALETTE.coral, i * 0.4, 0.92, 0, 0, 0, -0.32));
  }
  for (const side of [-1, 1]) {
    const x = side * 1.05;
    parts.push(boxPart(0.14, 1.05, 0.14, 0x9a643c, x, 0.48, -0.25, 0.24, 0, 0));
    parts.push(boxPart(0.14, 1.05, 0.14, 0x9a643c, x, 0.48, 0.25, -0.24, 0, 0));
    parts.push(boxPart(0.46, 0.09, 0.7, PALETTE.navy, x, 0.06, 0));
  }
  parts.push(conePart(0.24, 0.65, PALETTE.orange, -1.55, 0.32, 0, 0, 0, 0, 12));
  parts.push(conePart(0.24, 0.65, PALETTE.orange, 1.55, 0.32, 0, 0, 0, 0, 12));
  return mergeParts(parts);
}

export function createCrateGeometry(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const crate = (x: number, y: number, z: number, s: number) => {
    parts.push(boxPart(1.15 * s, 1.05 * s, 1.05 * s, 0xc8894e, x, y, z));
    const dark = 0x8d5732;
    for (const dz of [-0.54 * s, 0.54 * s]) {
      parts.push(boxPart(1.2 * s, 0.1 * s, 0.06, dark, x, y - 0.42 * s, z + dz));
      parts.push(boxPart(1.2 * s, 0.1 * s, 0.06, dark, x, y + 0.42 * s, z + dz));
      parts.push(boxPart(0.11 * s, 1.0 * s, 0.06, dark, x - 0.5 * s, y, z + dz));
      parts.push(boxPart(0.11 * s, 1.0 * s, 0.06, dark, x + 0.5 * s, y, z + dz));
      parts.push(boxPart(0.1 * s, 1.25 * s, 0.065, 0xe3b278, x, y, z + dz, 0, 0, 0.68));
    }
  };
  crate(-0.58, 0.54, 0, 1);
  crate(0.58, 0.54, 0.03, 1);
  crate(0, 1.57, 0, 0.92);
  return mergeParts(parts);
}

export function createCrabGeometry(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [
    sphPart(0.72, PALETTE.coral, 0, 0.52, 0, 1.25, 0.58, 0.92),
    sphPart(0.48, 0xff8d73, 0, 0.47, -0.25, 1.1, 0.45, 0.7),
  ];
  for (const side of [-1, 1]) {
    parts.push(cylPart(0.07, 0.07, 0.38, PALETTE.coral, side * 0.28, 0.95, -0.3, 0.2, 0, side * -0.15));
    parts.push(sphPart(0.13, PALETTE.cream, side * 0.32, 1.12, -0.34));
    parts.push(sphPart(0.075, PALETTE.navy, side * 0.33, 1.15, -0.42));
    parts.push(cylPart(0.08, 0.11, 0.75, PALETTE.coral, side * 0.95, 0.58, -0.25, -0.3, 0, side * -0.95));
    parts.push(sphPart(0.34, PALETTE.coral, side * 1.28, 0.72, -0.38, 1.1, 0.72, 1.2));
    parts.push(conePart(0.15, 0.42, PALETTE.coralDark, side * 1.42, 0.88, -0.62, -1.0, 0, side * -0.3));
    for (let i = 0; i < 3; i++) {
      parts.push(cylPart(0.045, 0.065, 0.78, PALETTE.coralDark, side * (0.72 + i * 0.1), 0.28, -0.18 + i * 0.26, 0.25 * (i - 1), 0, side * -1.05, 7));
    }
  }
  return mergeParts(parts);
}

export function createPuddleGeometry(): THREE.BufferGeometry {
  return mergeParts([
    cylPart(1, 1.05, 0.035, 0x3ec6dc, 0, 0.02, 0, 0, 0, 0, 28).scale(1.6, 1, 1.05),
    cylPart(0.6, 0.6, 0.042, 0x9af1f7, -0.35, 0.025, -0.15, 0, 0.4, 0, 20).scale(1.5, 1, 0.7),
  ]);
}
