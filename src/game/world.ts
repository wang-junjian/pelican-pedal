import * as THREE from "three";
import { GAME_CONFIG, PALETTE } from "./config";
import { boxPart, conePart, cylPart, mergeParts, roofPart, sphPart } from "./geometry";
import { hashNoise, mulberry32 } from "./prng";

interface RingSpec {
  mesh: THREE.InstancedMesh;
  count: number;
  offset: number;
  span: number;
  behind: number;
  baseZ: Float32Array;
  x: Float32Array;
  y: Float32Array;
  sx: Float32Array;
  sy: Float32Array;
  sz: Float32Array;
  rotY: Float32Array;
  sway?: boolean;
}

const _dummy = new THREE.Object3D();
const _color = new THREE.Color();

function makeCanvasTexture(w: number, h: number, draw: (ctx: CanvasRenderingContext2D) => void): THREE.CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d")!;
  draw(ctx);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

export class CoastalWorld {
  readonly scene: THREE.Scene;
  private sky: THREE.Mesh;
  private ocean: THREE.Mesh;
  private oceanUniforms = { uTime: { value: 0 } };
  private road: THREE.Mesh;
  private roadTex: THREE.CanvasTexture;
  private sand: THREE.Mesh;
  private leftWalk: THREE.Mesh;
  private leftGrass: THREE.Mesh;
  private sunLight: THREE.DirectionalLight;
  private hemi: THREE.HemisphereLight;
  private rings: RingSpec[] = [];
  private boats: THREE.InstancedMesh;
  private boatBaseX = new Float32Array(16);
  private boatBaseZ = new Float32Array(16);
  private boatScale = new Float32Array(16);
  private finishGroup = new THREE.Group();
  private lighthouseBeam = new THREE.Group();
  private gulls: THREE.Mesh[] = [];
  private geometries: THREE.BufferGeometry[] = [];
  private materials: THREE.Material[] = [];
  private textures: THREE.Texture[] = [];
  private finishBannerMat: THREE.MeshStandardMaterial;

  constructor(scene: THREE.Scene, highQuality: boolean) {
    this.scene = scene;
    scene.fog = new THREE.Fog(0xcdeef0, 75, 235);

    // Gradient sky dome with a warm sun halo.
    this.sky = new THREE.Mesh(
      new THREE.SphereGeometry(700, 32, 18),
      new THREE.ShaderMaterial({
        side: THREE.BackSide,
        depthWrite: false,
        uniforms: {
          uTop: { value: new THREE.Color(0x32a5dc) },
          uHorizon: { value: new THREE.Color(0xe4f6ef) },
          uWarm: { value: new THREE.Color(0xffe5b4) },
        },
        vertexShader: `varying vec3 vWorld; void main(){ vWorld = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
        fragmentShader: `varying vec3 vWorld; uniform vec3 uTop; uniform vec3 uHorizon; uniform vec3 uWarm;
          void main(){ float h = clamp(vWorld.y * 1.55, 0.0, 1.0); vec3 col = mix(uHorizon, uTop, pow(h, 0.72));
          vec3 sunDir = normalize(vec3(0.42, 0.34, -0.84)); float s = max(dot(normalize(vWorld), sunDir), 0.0);
          col = mix(col, uWarm, pow(s, 18.0) * 0.38); col += vec3(1.0,0.92,0.72) * pow(s, 260.0) * 1.2;
          gl_FragColor = vec4(col, 1.0); }`,
      }),
    );
    this.track(this.sky);
    scene.add(this.sky);

    this.hemi = new THREE.HemisphereLight(0xdff7ff, 0xe7c488, 1.55);
    scene.add(this.hemi);
    this.sunLight = new THREE.DirectionalLight(0xfff1d6, 2.55);
    this.sunLight.position.set(32, 48, 18);
    this.sunLight.castShadow = true;
    this.sunLight.shadow.mapSize.set(highQuality ? 2048 : 1024, highQuality ? 2048 : 1024);
    this.sunLight.shadow.camera.left = -24;
    this.sunLight.shadow.camera.right = 24;
    this.sunLight.shadow.camera.top = 26;
    this.sunLight.shadow.camera.bottom = -26;
    this.sunLight.shadow.camera.near = 1;
    this.sunLight.shadow.camera.far = 110;
    this.sunLight.shadow.bias = -0.0005;
    this.sunLight.shadow.normalBias = 0.035;
    scene.add(this.sunLight, this.sunLight.target);

    // Animated ocean shader with shallow-water gradient, moving wave bands and sun sparkles.
    this.oceanUniforms = { uTime: { value: 0 } };
    const oceanMat = new THREE.ShaderMaterial({
      uniforms: this.oceanUniforms,
      vertexShader: `uniform float uTime; varying vec3 vWorld; varying float vWave;
        void main(){ vec3 p = position; vec4 wp = modelMatrix * vec4(p,1.0);
        float w = sin(wp.x*0.32 + uTime*1.7)*0.10 + sin(wp.z*0.21 - uTime*1.3)*0.09 + sin((wp.x+wp.z)*0.55 + uTime*2.2)*0.035;
        wp.y += w; vWave = w; vWorld = wp.xyz; gl_Position = projectionMatrix * viewMatrix * wp; }`,
      fragmentShader: `uniform float uTime; varying vec3 vWorld; varying float vWave;
        void main(){ float shore = smoothstep(23.0, 85.0, vWorld.x);
        vec3 shallow = vec3(0.12,0.78,0.80); vec3 deep = vec3(0.03,0.40,0.66); vec3 col = mix(shallow, deep, shore);
        float bands = sin(vWorld.x*0.7 + sin(vWorld.z*0.08 + uTime)*2.2 - uTime*2.4);
        float foam = smoothstep(0.91, 0.99, bands) * (1.0 - smoothstep(24.0, 42.0, vWorld.x));
        float shoreFoam = 1.0 - smoothstep(0.3, 2.3, abs(vWorld.x - (24.5 + sin(vWorld.z*0.09 + uTime*0.8)*1.2 - mod(uTime*0.7, 3.0))));
        float sparkle = smoothstep(0.985, 1.0, sin(vWorld.x*2.1 + uTime*2.0)*sin(vWorld.z*1.7 - uTime*1.6)) * smoothstep(0.0,0.16,vWave);
        col = mix(col, vec3(0.92,1.0,0.98), clamp(foam*0.55 + shoreFoam*0.45,0.0,0.8));
        col += vec3(1.0,0.95,0.75) * sparkle * 0.7;
        float dist = length(vWorld.xz - cameraPosition.xz); float fogF = smoothstep(90.0, 230.0, dist);
        col = mix(col, vec3(0.80,0.93,0.94), fogF); gl_FragColor = vec4(col, 1.0); }`,
    });
    this.materials.push(oceanMat);
    this.ocean = new THREE.Mesh(new THREE.PlaneGeometry(540, 900, 70, 90), oceanMat);
    this.ocean.rotation.x = -Math.PI / 2;
    this.ocean.position.set(294, -0.55, 0);
    scene.add(this.ocean);
    this.geometries.push(this.ocean.geometry);

    // Road canvas texture: asphalt grain, coral bike lanes, lane dashes and directional arrows.
    const rng = mulberry32(90210);
    this.roadTex = makeCanvasTexture(512, 1024, (ctx) => {
      ctx.fillStyle = "#596b74";
      ctx.fillRect(0, 0, 512, 1024);
      for (let i = 0; i < 3200; i++) {
        const v = rng();
        ctx.fillStyle = v > 0.5 ? "rgba(255,255,255,0.045)" : "rgba(18,34,44,0.06)";
        ctx.fillRect(rng() * 512, rng() * 1024, 2, 2);
      }
      ctx.fillStyle = "#2b9b9b";
      ctx.fillRect(12, 0, 44, 1024);
      ctx.fillRect(456, 0, 44, 1024);
      ctx.fillStyle = "#fff3d6";
      ctx.fillRect(60, 0, 6, 1024);
      ctx.fillRect(446, 0, 6, 1024);
      for (let y = 40; y < 1024; y += 150) {
        ctx.fillRect(168, y, 7, 68);
        ctx.fillRect(337, y, 7, 68);
      }
      ctx.strokeStyle = "rgba(255,246,223,0.8)";
      ctx.lineWidth = 7;
      for (const cx of [113, 399]) {
        ctx.beginPath();
        ctx.moveTo(cx - 12, 790); ctx.lineTo(cx, 774); ctx.lineTo(cx + 12, 790);
        ctx.stroke();
      }
    });
    this.roadTex.wrapS = THREE.RepeatWrapping;
    this.roadTex.wrapT = THREE.RepeatWrapping;
    this.roadTex.repeat.set(1, 34);
    this.textures.push(this.roadTex);
    const roadMat = new THREE.MeshStandardMaterial({ map: this.roadTex, roughness: 0.92 });
    this.road = new THREE.Mesh(new THREE.PlaneGeometry(17.2, 816), roadMat);
    this.road.rotation.x = -Math.PI / 2;
    this.road.position.y = 0;
    this.road.receiveShadow = true;
    scene.add(this.road);
    this.track(this.road);

    const makeStrip = (w: number, color: number, x: number, y: number, roughness = 0.95) => {
      const mat = new THREE.MeshStandardMaterial({ color, roughness });
      this.materials.push(mat);
      const m = new THREE.Mesh(new THREE.PlaneGeometry(w, 900), mat);
      m.rotation.x = -Math.PI / 2;
      m.position.set(x, y, 0);
      m.receiveShadow = true;
      scene.add(m);
      this.geometries.push(m.geometry);
      return m;
    };
    this.leftWalk = makeStrip(5.4, 0xe8dcc3, -11.3, 0.025);
    this.sand = makeStrip(17, PALETTE.sand, 18.2, -0.18);
    this.leftGrass = makeStrip(52, 0x76b877, -40, -0.06);

    this.buildSceneryInstances();
    this.boats = this.buildBoats();

    // Finish arch, checker line and striped lighthouse at the end of the coast road.
    this.buildFinish();
    this.finishBannerMat = new THREE.MeshStandardMaterial({
      map: makeCanvasTexture(1024, 192, (ctx) => {
        ctx.fillStyle = "#16324a"; ctx.fillRect(0, 0, 1024, 192);
        ctx.strokeStyle = "#ffc83d"; ctx.lineWidth = 12; ctx.strokeRect(10, 10, 1004, 172);
        ctx.fillStyle = "#fff6df"; ctx.font = "900 76px system-ui, sans-serif"; ctx.textAlign = "center"; ctx.textBaseline = "middle";
        ctx.fillText("灯塔终点  ·  LIGHTHOUSE", 512, 98);
      }),
      roughness: 0.6,
    });
    this.textures.push(this.finishBannerMat.map!);
    this.materials.push(this.finishBannerMat);
    const banner = new THREE.Mesh(new THREE.BoxGeometry(14.2, 2.05, 0.3), this.finishBannerMat);
    banner.position.set(0, 6.5, 0);
    banner.castShadow = true;
    this.finishGroup.add(banner);
    scene.add(this.finishGroup);

    // Distant ambient gulls.
    const gullGeo = mergeParts([
      boxPart(0.08, 0.06, 0.55, 0xffffff, -0.3, 0.1, 0, 0, 0, 0.35),
      boxPart(0.08, 0.06, 0.55, 0xffffff, 0.3, 0.1, 0, 0, 0, -0.35),
      sphPart(0.11, 0xffffff, 0, 0, 0, 0.8, 0.8, 2.4),
      conePart(0.04, 0.18, PALETTE.beak, 0, 0, -0.28, -Math.PI / 2, 0, 0, 6),
    ]);
    const gullMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.8 });
    this.materials.push(gullMat);
    this.geometries.push(gullGeo);
    for (let i = 0; i < 10; i++) {
      const g = new THREE.Mesh(gullGeo, gullMat);
      this.gulls.push(g);
      scene.add(g);
    }
  }

  private track<T extends { geometry?: THREE.BufferGeometry; material?: THREE.Material | THREE.Material[] }>(m: T): T {
    if (m.geometry) this.geometries.push(m.geometry);
    if (m.material) {
      if (Array.isArray(m.material)) this.materials.push(...m.material);
      else this.materials.push(m.material);
    }
    return m;
  }

  private makeInstanced(geo: THREE.BufferGeometry, mat: THREE.Material, count: number, castShadow: boolean, colors?: number[]): THREE.InstancedMesh {
    this.geometries.push(geo);
    this.materials.push(mat);
    const mesh = new THREE.InstancedMesh(geo, mat, count);
    mesh.castShadow = castShadow;
    mesh.receiveShadow = true;
    mesh.frustumCulled = false;
    if (colors) {
      for (let i = 0; i < count; i++) mesh.setColorAt(i, _color.setHex(colors[i % colors.length]));
      mesh.instanceColor!.needsUpdate = true;
    }
    this.scene.add(mesh);
    return mesh;
  }

  private addRing(mesh: THREE.InstancedMesh, count: number, spacing: number, behind: number, rng: () => number, xFn: (i: number) => number, y = 0, sMin = 1, sMax = 1, sway = false, offset = 0): RingSpec {
    const span = count * spacing;
    const spec: RingSpec = {
      mesh, count, offset, span, behind,
      baseZ: new Float32Array(count), x: new Float32Array(count), y: new Float32Array(count),
      sx: new Float32Array(count), sy: new Float32Array(count), sz: new Float32Array(count), rotY: new Float32Array(count), sway,
    };
    for (let i = 0; i < count; i++) {
      spec.baseZ[i] = -i * spacing - rng() * spacing * 0.35;
      spec.x[i] = xFn(i);
      spec.y[i] = y;
      const s = sMin + rng() * (sMax - sMin);
      spec.sx[i] = s; spec.sy[i] = s * (0.9 + rng() * 0.22); spec.sz[i] = s;
      spec.rotY[i] = rng() * Math.PI * 2;
    }
    this.rings.push(spec);
    return spec;
  }

  private buildSceneryInstances(): void {
    const rng = mulberry32(20261222);
    const vertexMat = (rough = 0.85) => new THREE.MeshStandardMaterial({ vertexColors: true, roughness: rough });

    // Curved-trunk palms with low-poly drooping fronds.
    const trunkParts: THREE.BufferGeometry[] = [];
    for (let s = 0; s < 5; s++) {
      trunkParts.push(cylPart(0.16 - s * 0.015, 0.2 - s * 0.015, 1.15, s % 2 ? 0xa77849 : 0x94653d, s * 0.075, 0.55 + s * 1.02, 0, 0, 0, -0.12, 7));
    }
    const crownY = 5.45, crownX = 0.34;
    for (let i = 0; i < 7; i++) {
      const a = (i / 7) * Math.PI * 2;
      const l2 = new THREE.ConeGeometry(0.34, 3.1, 5);
      l2.scale(1, 1, 0.32);
      l2.translate(0, 1.45, 0);
      l2.rotateZ(-1.95);
      l2.rotateY(-a);
      trunkParts.push(tintSimple(l2, i % 2 ? 0x3f9b59 : 0x55b869, crownX, crownY, 0));
    }
    const palmGeo = mergeParts(trunkParts);
    const palms = this.makeInstanced(palmGeo, vertexMat(0.85), 64, true, [0xffffff, 0xf4ffe8, 0xe4ffea]);
    this.addRing(palms, 32, 13, 35, rng, () => -13.4 - rng() * 1.4, 0, 0.85, 1.15, true, 0);
    this.addRing(palms, 32, 13, 35, rng, () => 11.2 + rng() * 1.2, -0.12, 0.75, 1.05, true, 32);
    // Both sides in one draw call: fold ring metadata by making a custom second mesh? Keep left/right separate for crisp spacing (still only 2 calls).

    // Pastel coastal town on the left: bodies, terracotta roofs and windows/awnings in 3 draw calls.
    const houseColors = [0xfff1d6, 0xf7b7a3, 0x9edbd3, 0xffd98e, 0xc8c7f2, 0xf49aa2, 0xbfe3a5];
    const bodyMesh = this.makeInstanced(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.86 }), 42, true, houseColors);
    const roofMesh = this.makeInstanced(roofPart(1.2, 0.5, 1.2, 0xffffff, 0), new THREE.MeshStandardMaterial({ color: 0xc9553d, roughness: 0.82 }), 42, true, [0xffffff, 0xffe3d4, 0xf4c7b5]);
    const trimParts: THREE.BufferGeometry[] = [];
    for (const z of [-1.35, 1.35]) {
      for (const y of [-0.85, 1.05]) {
        trimParts.push(boxPart(0.1, 0.95, 0.82, 0x28526b, 0, y, z));
        trimParts.push(boxPart(0.12, 0.14, 0.98, 0xffffff, 0.02, y + 0.55, z));
      }
    }
    trimParts.push(boxPart(0.12, 1.65, 0.85, 0x6d4934, 0, -1.05, 0));
    trimParts.push(boxPart(0.65, 0.16, 4.4, PALETTE.coral, 0.26, 0.25, 0, 0, 0, -0.25));
    const trimGeo = mergeParts(trimParts);
    const trimMesh = this.makeInstanced(trimGeo, vertexMat(0.8), 42, false);
    const hCount = 42, hSpan = 14 * hCount;
    const hX = new Float32Array(hCount), hW = new Float32Array(hCount), hH = new Float32Array(hCount), hD = new Float32Array(hCount);
    for (let i = 0; i < hCount; i++) {
      hX[i] = -22.5 - (i % 2) * 4.5 - rng() * 2.2;
      hW[i] = 4.6 + rng() * 2.4;
      hH[i] = 4.8 + rng() * 5.4;
      hD[i] = 5.2 + rng() * 2.2;
    }
    // House ring stored as 3 linked rings sharing base coordinates.
    const makeLinkedRing = (mesh: THREE.InstancedMesh, kind: "body" | "roof" | "trim") => {
      const spec: RingSpec = {
        mesh, count: hCount, offset: 0, span: hSpan, behind: 45,
        baseZ: new Float32Array(hCount), x: new Float32Array(hCount), y: new Float32Array(hCount),
        sx: new Float32Array(hCount), sy: new Float32Array(hCount), sz: new Float32Array(hCount), rotY: new Float32Array(hCount),
      };
      for (let i = 0; i < hCount; i++) {
        spec.baseZ[i] = -i * 14 - (i % 2) * 3.5;
        spec.x[i] = hX[i];
        spec.rotY[i] = kind === "trim" ? 0 : Math.PI / 2; // front faces +X toward the road
        if (kind === "body") {
          spec.y[i] = hH[i] / 2;
          spec.sx[i] = hW[i]; spec.sy[i] = hH[i]; spec.sz[i] = hD[i];
        } else if (kind === "roof") {
          spec.y[i] = hH[i];
          spec.sx[i] = hW[i] * 1.12; spec.sy[i] = 3.2; spec.sz[i] = hD[i] * 1.12;
        } else {
          spec.x[i] = hX[i] + hD[i] / 2 + 0.08;
          spec.y[i] = hH[i] * 0.52;
          spec.sx[i] = 1; spec.sy[i] = 1; spec.sz[i] = hW[i] / 5;
        }
      }
      this.rings.push(spec);
    };
    makeLinkedRing(bodyMesh, "body");
    makeLinkedRing(roofMesh, "roof");
    makeLinkedRing(trimMesh, "trim");

    // Colorful beach umbrellas.
    const umbParts: THREE.BufferGeometry[] = [cylPart(0.04, 0.04, 2.2, 0xf7ead0, 0, 1.05, 0, 0, 0, 0, 7)];
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2;
      umbParts.push(conePart(1.35, 0.62, i % 2 ? 0xfff4dc : i % 4 === 1 ? 0xef5d47 : 0x26a7b3, 0, 2.05, 0, 0, a, 0, 8));
      break;
    }
    // Alternating canopy segments as slim wedges built from cones rotated around Y.
    umbParts.pop();
    for (let i = 0; i < 8; i++) {
      const seg = new THREE.ConeGeometry(1.4, 0.65, 8, 1, false, (i / 8) * Math.PI * 2, Math.PI / 4 + 0.01);
      umbParts.push(tintSimple(seg, i % 2 ? 0xfff4dc : i % 4 === 1 ? 0xef5d47 : 0x26a7b3, 0, 2.05, 0));
    }
    const umbMesh = this.makeInstanced(mergeParts(umbParts), vertexMat(0.8), 34, true);
    this.addRing(umbMesh, 34, 17, 35, rng, () => 14 + rng() * 7, -0.12, 0.85, 1.2);

    // Shoreline rocks, lamp posts and boardwalk rail posts.
    const rocks = this.makeInstanced(tintSimple(new THREE.DodecahedronGeometry(1, 0), 0x9da8a3), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95 }), 48, true, [0xffffff, 0xd5c9b5, 0xb9d2cb]);
    this.addRing(rocks, 48, 10, 40, rng, () => 25.5 + rng() * 5, -0.3, 0.45, 1.4);

    const lampGeo = mergeParts([
      cylPart(0.08, 0.12, 4.6, PALETTE.navy, 0, 2.3, 0, 0, 0, 0, 8),
      boxPart(0.75, 0.08, 0.08, PALETTE.navy, 0.3, 4.52, 0),
      boxPart(0.36, 0.42, 0.36, 0xffe7a3, 0.62, 4.28, 0),
      conePart(0.32, 0.25, PALETTE.navy, 0.62, 4.6, 0, 0, 0, 0, 4),
    ]);
    const lamps = this.makeInstanced(lampGeo, vertexMat(0.65), 34, true);
    this.addRing(lamps, 34, 19, 38, rng, () => -9.5, 0, 1, 1);

    const postGeo = mergeParts([
      boxPart(0.18, 1.1, 0.18, 0xfff4dc, 0, 0.55, 0),
      boxPart(0.25, 0.1, 0.25, PALETTE.coral, 0, 1.12, 0),
    ]);
    const posts = this.makeInstanced(postGeo, vertexMat(0.8), 72, false);
    const postRing = this.addRing(posts, 72, 3.4, 35, rng, () => 9.45, 0, 1, 1);
    for (let i = 0; i < postRing.count; i++) postRing.baseZ[i] = -i * 3.4;
    const rails = this.makeInstanced(new THREE.BoxGeometry(0.08, 0.08, 3.45), new THREE.MeshStandardMaterial({ color: 0xfff4dc, roughness: 0.8 }), 72, false);
    const railSpec: RingSpec = {
      mesh: rails, count: 72, offset: 0, span: 72 * 3.4, behind: 35,
      baseZ: new Float32Array(72), x: new Float32Array(72), y: new Float32Array(72),
      sx: new Float32Array(72).fill(1), sy: new Float32Array(72).fill(1), sz: new Float32Array(72).fill(1), rotY: new Float32Array(72),
    };
    for (let i = 0; i < 72; i++) { railSpec.baseZ[i] = -i * 3.4 - 1.7; railSpec.x[i] = 9.45; railSpec.y[i] = 0.85; }
    this.rings.push(railSpec);

    // Hazy coastal hills far inland and out on the horizon.
    const hills = this.makeInstanced(tintSimple(new THREE.ConeGeometry(1, 1, 7), 0x76a7a0), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1 }), 16, false, [0xffffff, 0x88b5aa, 0x709c99]);
    this.addRing(hills, 16, 62, 60, rng, (i) => (i % 2 ? -95 - rng() * 45 : 210 + rng() * 120), -4, 18, 34);

    // Custom gable roofs and tapered palms can use larger X/Z scales cleanly.
    void hashNoise;
  }

  private buildBoats(): THREE.InstancedMesh {
    const sailGeo = (() => {
      const pos = new Float32Array([
        0, 1.2, 0, 0, 6.4, 0, 2.3, 1.2, 0,
        0, 1.3, 0.05, -1.8, 1.3, 0.05, 0, 5.1, 0.05,
      ]);
      const g = new THREE.BufferGeometry();
      g.setAttribute("position", new THREE.BufferAttribute(pos, 3));
      g.computeVertexNormals();
      const parts = [
        cylPart(0.06, 0.07, 6.5, 0x5c4331, 0, 3.2, 0, 0, 0, 0, 6),
        tintSimple(g, 0xfff8e8),
        boxPart(2.8, 0.75, 5.2, 0xef5d47, 0, 0.35, 0),
        boxPart(2.3, 0.2, 4.5, 0xfff3dc, 0, 0.76, 0),
      ];
      return mergeParts(parts);
    })();
    const mat = new THREE.MeshStandardMaterial({ vertexColors: true, side: THREE.DoubleSide, roughness: 0.8 });
    const mesh = this.makeInstanced(sailGeo, mat, 16, false, [0xffffff, 0xd9f8ff, 0xffe3c8]);
    const rng = mulberry32(777);
    for (let i = 0; i < 16; i++) {
      this.boatBaseX[i] = 48 + rng() * 125;
      this.boatBaseZ[i] = -i * 41 - rng() * 20;
      this.boatScale[i] = 0.75 + rng() * 0.85;
    }
    return mesh;
  }

  private buildFinish(): void {
    const mat = (c: number, extra: Partial<THREE.MeshStandardMaterialParameters> = {}) => {
      const m = new THREE.MeshStandardMaterial({ color: c, roughness: 0.65, ...extra });
      this.materials.push(m);
      return m;
    };
    const teal = mat(PALETTE.bikeTeal), cream = mat(PALETTE.cream), coral = mat(PALETTE.coral);
    for (const side of [-1, 1]) {
      const post = new THREE.Mesh(new THREE.CylinderGeometry(0.34, 0.4, 7.6, 14), teal);
      post.position.set(side * 8, 3.8, 0);
      post.castShadow = true;
      this.finishGroup.add(post);
      const flag = new THREE.Mesh(new THREE.BoxGeometry(1.2, 0.7, 0.06), side > 0 ? coral : cream);
      flag.position.set(side * 8, 7.7, 0);
      this.finishGroup.add(flag);
    }
    const beam = new THREE.Mesh(new THREE.BoxGeometry(16.6, 0.3, 0.5), teal);
    beam.position.set(0, 7.55, 0);
    this.finishGroup.add(beam);

    // Checker finish line.
    const checker = new THREE.Mesh(
      new THREE.PlaneGeometry(17, 2.4, 16, 2),
      new THREE.MeshBasicMaterial({ map: makeCanvasTexture(512, 64, (ctx) => {
        for (let x = 0; x < 16; x++) for (let y = 0; y < 2; y++) {
          ctx.fillStyle = (x + y) % 2 ? "#16324a" : "#fff6df";
          ctx.fillRect(x * 32, y * 32, 32, 32);
        }
      }) }),
    );
    this.textures.push((checker.material as THREE.MeshBasicMaterial).map!);
    checker.rotation.x = -Math.PI / 2;
    checker.position.y = 0.04;
    this.finishGroup.add(checker);

    const lightGroup = new THREE.Group();
    lightGroup.position.set(21, 0, -28);
    for (let i = 0; i < 6; i++) {
      const rBottom = 2.5 - i * 0.16, rTop = rBottom - 0.14;
      const seg = new THREE.Mesh(new THREE.CylinderGeometry(rTop, rBottom, 3.1, 20), i % 2 ? coral : cream);
      seg.position.y = 1.2 + i * 3.1;
      seg.castShadow = true;
      lightGroup.add(seg);
    }
    const gallery = new THREE.Mesh(new THREE.CylinderGeometry(2.2, 2.2, 0.35, 24), teal);
    gallery.position.y = 19.4;
    lightGroup.add(gallery);
    const lantern = new THREE.Mesh(new THREE.CylinderGeometry(1.25, 1.25, 2.2, 16), mat(0xffe899, { emissive: 0xffc83d, emissiveIntensity: 1.3 }));
    lantern.position.y = 20.6;
    lightGroup.add(lantern);
    const cap = new THREE.Mesh(new THREE.ConeGeometry(1.85, 2.3, 20), coral);
    cap.position.y = 22.8;
    lightGroup.add(cap);
    const rock = new THREE.Mesh(new THREE.DodecahedronGeometry(7, 1), mat(0xb5b5a8));
    rock.scale.set(1.6, 0.55, 1.4);
    rock.position.y = -1.2;
    lightGroup.add(rock);

    this.lighthouseBeam.position.y = 20.6;
    const beamMat = new THREE.MeshBasicMaterial({ color: 0xfff3b0, transparent: true, opacity: 0.16, depthWrite: false, blending: THREE.AdditiveBlending });
    this.materials.push(beamMat);
    for (const dir of [-1, 1]) {
      const cone = new THREE.Mesh(new THREE.ConeGeometry(5.5, 42, 16, 1, true), beamMat);
      cone.rotation.z = dir * Math.PI / 2;
      cone.position.x = dir * 21;
      this.lighthouseBeam.add(cone);
    }
    lightGroup.add(this.lighthouseBeam);
    this.finishGroup.add(lightGroup);
  }

  update(playerZ: number, time: number, cameraPos: THREE.Vector3): void {
    this.oceanUniforms.uTime.value = time;
    this.sky.position.copy(cameraPos);
    this.ocean.position.z = playerZ - 160;
    this.sand.position.z = playerZ - 160;
    this.leftWalk.position.z = playerZ - 160;
    this.leftGrass.position.z = playerZ - 160;
    this.road.position.z = playerZ - 180;
    this.roadTex.offset.y = -this.road.position.z / 24;

    this.sunLight.position.set(32, 48, playerZ + 18);
    this.sunLight.target.position.set(0, 0, playerZ - 18);

    for (const spec of this.rings) {
      for (let j = 0; j < spec.count; j++) {
        const i = spec.offset + j;
        // Keep instances anchored to fixed world Z positions; only wrap once they fall behind the camera window.
        const cycle = Math.ceil((playerZ + spec.behind - spec.baseZ[j]) / spec.span) - 1;
        const z = spec.baseZ[j] + cycle * spec.span;
        _dummy.position.set(spec.x[j], spec.y[j], z);
        _dummy.rotation.set(0, spec.rotY[j] + (spec.sway ? Math.sin(time * 1.2 + j) * 0.025 : 0), 0);
        _dummy.scale.set(spec.sx[j], spec.sy[j], spec.sz[j]);
        _dummy.updateMatrix();
        spec.mesh.setMatrixAt(i, _dummy.matrix);
      }
      spec.mesh.instanceMatrix.needsUpdate = true;
    }

    const bSpan = 16 * 41;
    for (let i = 0; i < 16; i++) {
      const cycle = Math.ceil((playerZ + 30 - this.boatBaseZ[i]) / bSpan) - 1;
      const z = this.boatBaseZ[i] + cycle * bSpan;
      _dummy.position.set(this.boatBaseX[i], -0.55 + Math.sin(time * 1.3 + i) * 0.12, z);
      _dummy.rotation.set(Math.sin(time * 1.5 + i) * 0.035, (i % 3 - 1) * 0.45, Math.cos(time * 1.1 + i) * 0.045);
      _dummy.scale.setScalar(this.boatScale[i]);
      _dummy.updateMatrix();
      this.boats.setMatrixAt(i, _dummy.matrix);
    }
    this.boats.instanceMatrix.needsUpdate = true;

    this.finishGroup.position.z = -GAME_CONFIG.stageLength;
    this.finishGroup.visible = Math.abs(playerZ - (-GAME_CONFIG.stageLength)) < 360 || playerZ < -GAME_CONFIG.stageLength;
    this.lighthouseBeam.rotation.y = time * 0.65;

    for (let i = 0; i < this.gulls.length; i++) {
      const a = time * (0.18 + (i % 3) * 0.05) + i * 0.7;
      const g = this.gulls[i];
      g.position.set(Math.cos(a) * (18 + (i % 4) * 7) + 6, 12 + (i % 5) * 2.4 + Math.sin(time * 2 + i) * 0.5, playerZ - 38 + Math.sin(a) * 28 - i * 6);
      g.rotation.y = -a + Math.PI / 2;
      g.rotation.z = Math.sin(time * 6 + i) * 0.14;
    }
  }

  setQuality(high: boolean): void {
    const size = high ? 2048 : 1024;
    if (this.sunLight.shadow.mapSize.x !== size) {
      this.sunLight.shadow.mapSize.set(size, size);
      this.sunLight.shadow.map?.dispose();
      this.sunLight.shadow.map = null;
    }
    this.sunLight.castShadow = high;
  }

  dispose(): void {
    for (const g of new Set(this.geometries)) g.dispose();
    for (const m of new Set(this.materials)) m.dispose();
    for (const t of new Set(this.textures)) t.dispose();
  }
}

function tintSimple(geo: THREE.BufferGeometry, color: number, x = 0, y = 0, z = 0): THREE.BufferGeometry {
  const g = geo.index ? geo.toNonIndexed() : geo.clone();
  geo.dispose();
  for (const key of Object.keys(g.attributes)) if (key !== "position" && key !== "normal") g.deleteAttribute(key);
  g.translate(x, y, z);
  const c = new THREE.Color(color);
  const n = g.attributes.position.count;
  const arr = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) { arr[i * 3] = c.r; arr[i * 3 + 1] = c.g; arr[i * 3 + 2] = c.b; }
  g.setAttribute("color", new THREE.BufferAttribute(arr, 3));
  return g;
}
