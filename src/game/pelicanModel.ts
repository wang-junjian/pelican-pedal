import * as THREE from "three";
import { PALETTE } from "./config";
import { billPart, mergeParts } from "./geometry";

export interface RiderPose {
  dt: number;
  time: number;
  speed: number;
  steer: number;
  jumpY: number;
  grounded: boolean;
  surging: boolean;
  invulnerable: number;
  gameover: boolean;
  title: boolean;
  wobble: number;
}

const UP = new THREE.Vector3(0, 1, 0);
const _dir = new THREE.Vector3();
const _mid = new THREE.Vector3();
const _foot = new THREE.Vector3();
const _ankle = new THREE.Vector3();

export class PelicanBike {
  readonly root = new THREE.Group();
  readonly lean = new THREE.Group();
  private wheels: THREE.Group[] = [];
  private frontAssembly = new THREE.Group();
  private rider = new THREE.Group();
  private bodyGroup = new THREE.Group();
  private headGroup = new THREE.Group();
  private pouchPivot = new THREE.Group();
  private mouthMesh: THREE.Mesh | null = null;
  private leftWing = new THREE.Group();
  private rightWing = new THREE.Group();
  private scarfTailA = new THREE.Group();
  private scarfTailA2 = new THREE.Group();
  private crankL = new THREE.Group();
  private crankR = new THREE.Group();
  private legs: Array<{ hip: THREE.Vector3; knee: THREE.Vector3; thigh: THREE.Mesh; shin: THREE.Mesh; kneeJoint: THREE.Mesh; foot: THREE.Group; side: number }> = [];
  private pedalPlatforms: THREE.Mesh[] = [];
  private shadow: THREE.Mesh;
  private shield: THREE.Mesh;
  private surgeRing: THREE.Mesh;
  private crankAngle = 0;
  private wheelSpin = 0;
  private chompTimer = 0;
  private materials: THREE.Material[] = [];

  constructor(scene: THREE.Scene) {
    const std = (color: number, roughness = 0.72, metalness = 0.02) => {
      const m = new THREE.MeshStandardMaterial({ color, roughness, metalness });
      this.materials.push(m);
      return m;
    };
    const feather = std(PALETTE.feather, 0.82);
    const featherShade = std(PALETTE.featherShade, 0.85);
    const wingTip = std(PALETTE.wingTip, 0.78);
    const beakMat = std(PALETTE.beak, 0.48);
    const tipMat = std(PALETTE.beakTip, 0.55);
    const pouchMat = std(PALETTE.pouch, 0.62);
    const orangeMat = std(PALETTE.orange, 0.55);
    const navyMat = std(PALETTE.navy, 0.7);
    const tealMat = std(PALETTE.bikeTeal, 0.36, 0.25);
    const darkMetal = std(PALETTE.bikeDark, 0.35, 0.55);
    const silverMat = std(0xe9eef0, 0.28, 0.7);
    const tireMat = std(PALETTE.tire, 0.9);
    const coralMat = std(PALETTE.coral, 0.55);
    const tanMat = std(0xc89355, 0.88);
    const woodDark = std(0x8b5a32, 0.88);
    const goldMat = std(PALETTE.gold, 0.35, 0.5);

    const addMesh = (parent: THREE.Object3D, geo: THREE.BufferGeometry, mat: THREE.Material, pos?: [number, number, number], scale?: [number, number, number], cast = true) => {
      const m = new THREE.Mesh(geo, mat);
      if (pos) m.position.set(...pos);
      if (scale) m.scale.set(...scale);
      m.castShadow = cast;
      m.receiveShadow = true;
      parent.add(m);
      return m;
    };
    const bar = (parent: THREE.Object3D, a: THREE.Vector3, b: THREE.Vector3, r: number, mat: THREE.Material, segments = 10) => {
      const g = new THREE.CylinderGeometry(r, r, a.distanceTo(b), segments);
      const m = addMesh(parent, g, mat);
      this.placeBar(m, a, b);
      return m;
    };

    this.root.add(this.lean);
    scene.add(this.root);

    // Contact shadow stays on the road while the bicycle jumps.
    this.shadow = new THREE.Mesh(
      new THREE.CircleGeometry(1.65, 32),
      new THREE.MeshBasicMaterial({ color: 0x122a3a, transparent: true, opacity: 0.28, depthWrite: false }),
    );
    this.shadow.rotation.x = -Math.PI / 2;
    this.shadow.position.y = 0.025;
    scene.add(this.shadow);

    this.shield = new THREE.Mesh(
      new THREE.SphereGeometry(2.25, 20, 14),
      new THREE.MeshBasicMaterial({ color: 0x8ef4ff, transparent: true, opacity: 0.16, wireframe: false, depthWrite: false, blending: THREE.AdditiveBlending }),
    );
    this.shield.position.set(0, 1.7, -0.1);
    this.shield.scale.set(0.85, 1, 1.05);
    this.shield.visible = false;
    this.lean.add(this.shield);

    this.surgeRing = new THREE.Mesh(
      new THREE.TorusGeometry(1.45, 0.06, 8, 40),
      new THREE.MeshBasicMaterial({ color: PALETTE.gold, transparent: true, opacity: 0.85, depthWrite: false }),
    );
    this.surgeRing.rotation.x = Math.PI / 2;
    this.surgeRing.position.y = 0.12;
    this.surgeRing.visible = false;
    this.root.add(this.surgeRing);

    // Bicycle wheels (forward is -Z, axle is X).
    const makeWheel = (z: number) => {
      const w = new THREE.Group();
      w.position.set(0, 0.67, z);
      const tireGeo = new THREE.TorusGeometry(0.56, 0.085, 12, 36);
      tireGeo.rotateY(Math.PI / 2);
      addMesh(w, tireGeo, tireMat);
      const rimParts: THREE.BufferGeometry[] = [
        new THREE.TorusGeometry(0.49, 0.024, 8, 36).rotateY(Math.PI / 2),
        new THREE.CylinderGeometry(0.065, 0.065, 0.28, 12).rotateZ(Math.PI / 2),
      ];
      for (let i = 0; i < 8; i++) {
        rimParts.push(new THREE.BoxGeometry(0.018, 0.94, 0.018).rotateX((i * Math.PI) / 8));
      }
      const mergedRim = mergeParts(rimParts);
      addMesh(w, mergedRim, silverMat);
      this.lean.add(w);
      this.wheels.push(w);
      return w;
    };
    makeWheel(0.95);
    const frontWheel = makeWheel(-1.08);

    // Frame and fenders.
    const v = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
    bar(this.lean, v(0, 0.67, 0.95), v(0, 1.36, 0.52), 0.045, tealMat);
    bar(this.lean, v(0, 0.67, 0.95), v(0, 0.72, 0.38), 0.04, tealMat);
    bar(this.lean, v(0, 0.72, 0.38), v(0, 1.36, 0.52), 0.052, tealMat);
    bar(this.lean, v(0, 1.36, 0.52), v(0, 1.47, -0.68), 0.05, tealMat);
    bar(this.lean, v(0, 0.72, 0.38), v(0, 1.47, -0.68), 0.055, tealMat);
    bar(this.lean, v(0, 1.47, -0.68), v(0, 1.22, -0.8), 0.055, tealMat);
    for (const side of [-1, 1]) {
      bar(this.lean, v(side * 0.13, 0.67, 0.95), v(side * 0.13, 1.32, 0.54), 0.028, darkMetal, 8);
      bar(this.lean, v(side * 0.12, 0.67, 0.95), v(side * 0.12, 0.72, 0.38), 0.028, darkMetal, 8);
    }
    bar(this.lean, v(0, 1.3, 0.62), v(0, 1.54, 0.68), 0.04, silverMat);
    addMesh(this.lean, new THREE.CapsuleGeometry(0.13, 0.32, 6, 12), woodDark, [0, 1.56, 0.7], [1.1, 1, 1.4]).rotation.x = Math.PI / 2;
    const fenderRear = new THREE.TorusGeometry(0.66, 0.04, 6, 24, Math.PI * 0.85);
    fenderRear.rotateY(Math.PI / 2);
    fenderRear.rotateX(-0.2);
    addMesh(this.lean, fenderRear, tealMat, [0, 0.67, 0.95]);

    // Front fork, steering assembly, handlebars, bell and basket.
    this.frontAssembly.position.set(0, 1.47, -0.74);
    this.lean.add(this.frontAssembly);
    for (const side of [-1, 1]) {
      bar(this.frontAssembly, v(side * 0.12, 0, 0), v(side * 0.12, -0.8, -0.34), 0.036, tealMat);
    }
    bar(this.frontAssembly, v(0, 0.02, 0), v(0, 0.42, -0.04), 0.045, silverMat);
    bar(this.frontAssembly, v(-0.62, 0.4, -0.06), v(0.62, 0.4, -0.06), 0.04, darkMetal);
    for (const side of [-1, 1]) {
      const grip = bar(this.frontAssembly, v(side * 0.46, 0.4, -0.06), v(side * 0.68, 0.39, 0.04), 0.06, coralMat);
      grip.castShadow = true;
    }
    addMesh(this.frontAssembly, new THREE.SphereGeometry(0.09, 14, 10), goldMat, [0.25, 0.49, -0.06]);
    addMesh(this.frontAssembly, new THREE.CylinderGeometry(0.1, 0.11, 0.17, 16), new THREE.MeshStandardMaterial({ color: 0xfff2a8, emissive: 0xffd56b, emissiveIntensity: 0.55 }), [0, -0.12, -0.28]).rotation.x = Math.PI / 2;
    this.materials.push(this.frontAssembly.children[this.frontAssembly.children.length - 1] instanceof THREE.Mesh ? (this.frontAssembly.children[this.frontAssembly.children.length - 1] as THREE.Mesh).material as THREE.Material : std(0xffffff));
    // Woven basket + fish peeking out.
    addMesh(this.frontAssembly, new THREE.BoxGeometry(0.82, 0.46, 0.58), tanMat, [0, -0.04, -0.42]);
    for (let i = -2; i <= 2; i++) {
      addMesh(this.frontAssembly, new THREE.BoxGeometry(0.05, 0.47, 0.6), woodDark, [i * 0.16, -0.04, -0.42], undefined, false);
    }
    for (const [x, rot] of [[-0.2, -0.35], [0.18, 0.3]] as Array<[number, number]>) {
      const fishTail = addMesh(this.frontAssembly, new THREE.ConeGeometry(0.18, 0.38, 4), beakMat, [x, 0.26, -0.44]);
      fishTail.rotation.z = rot;
    }

    // Reposition front wheel under steering fork using a nested rotating holder.
    this.lean.remove(frontWheel);
    frontWheel.position.set(0, -0.8, -0.34);
    this.frontAssembly.add(frontWheel);

    // Chainring, cranks and pedals.
    const chainRing = new THREE.CylinderGeometry(0.2, 0.2, 0.05, 24);
    chainRing.rotateZ(Math.PI / 2);
    addMesh(this.lean, chainRing, darkMetal, [0.12, 0.72, 0.38]);
    bar(this.lean, v(0.16, 0.72, 0.38), v(0.16, 0.72, 0.92), 0.025, darkMetal, 6);
    this.crankR.position.set(0.26, 0.72, 0.38);
    this.crankL.position.set(-0.26, 0.72, 0.38);
    this.lean.add(this.crankR, this.crankL);
    for (const [crank, side] of [[this.crankR, 1], [this.crankL, -1]] as Array<[THREE.Group, number]>) {
      bar(crank, v(0, 0, 0), v(0, 0.32, 0), 0.032, silverMat, 8);
      const platform = addMesh(crank, new THREE.BoxGeometry(0.28, 0.055, 0.19), darkMetal, [side * 0.22, 0.32, 0]);
      addMesh(platform, new THREE.BoxGeometry(0.24, 0.012, 0.04), coralMat, [0, 0.033, 0], undefined, false);
      this.pedalPlatforms.push(platform);
    }

    // Pelican body, tail and wings.
    this.rider.position.set(0, 0, 0);
    this.lean.add(this.rider);
    this.bodyGroup.position.set(0, 2.02, 0.34);
    this.rider.add(this.bodyGroup);
    addMesh(this.bodyGroup, new THREE.SphereGeometry(0.68, 24, 18), feather, [0, 0, 0], [0.88, 1.05, 1.12]).rotation.x = -0.32;
    addMesh(this.bodyGroup, new THREE.SphereGeometry(0.5, 20, 14), featherShade, [0, -0.05, -0.22], [0.9, 0.95, 0.95]);
    for (let i = -1; i <= 1; i++) {
      const tail = addMesh(this.bodyGroup, new THREE.ConeGeometry(0.16, 0.65, 8), wingTip, [i * 0.16, -0.08, 0.8]);
      tail.rotation.x = Math.PI / 2 + 0.35;
      tail.rotation.z = i * -0.2;
    }

    const makeWing = (side: number, wing: THREE.Group) => {
      wing.position.set(side * 0.5, 2.26, 0.28);
      this.rider.add(wing);
      const main = addMesh(wing, new THREE.SphereGeometry(0.55, 18, 14), feather, [side * 0.22, -0.22, 0.1], [0.42, 1.12, 1.25]);
      main.rotation.x = 0.48;
      main.rotation.z = side * -0.35;
      for (let i = 0; i < 4; i++) {
        const f = addMesh(wing, new THREE.ConeGeometry(0.12, 0.62, 7), wingTip, [side * (0.28 + i * 0.035), -0.55 + i * 0.06, 0.25 + i * 0.12]);
        f.rotation.x = Math.PI - 0.55;
      }
    };
    makeWing(-1, this.leftWing);
    makeWing(1, this.rightWing);

    // S-curved neck, head, captain cap and signature long bill + gular pouch.
    const neckCurve = new THREE.CatmullRomCurve3([
      v(0, 2.42, 0.05), v(0, 2.68, -0.12), v(0, 2.96, -0.2), v(0, 3.13, -0.42),
    ]);
    addMesh(this.rider, new THREE.TubeGeometry(neckCurve, 20, 0.235, 14, false), feather);
    const scarfRing = new THREE.TorusGeometry(0.245, 0.065, 10, 24);
    scarfRing.rotateX(Math.PI / 2 - 0.35);
    addMesh(this.rider, scarfRing, coralMat, [0, 2.63, -0.06]);
    this.scarfTailA.position.set(0.18, 2.62, 0.16);
    this.rider.add(this.scarfTailA);
    addMesh(this.scarfTailA, new THREE.BoxGeometry(0.18, 0.06, 0.62), coralMat, [0, -0.05, 0.28]);
    this.scarfTailA2.position.set(0.26, 2.62, 0.12);
    this.rider.add(this.scarfTailA2);
    addMesh(this.scarfTailA2, new THREE.BoxGeometry(0.14, 0.05, 0.48), coralMat, [0, -0.1, 0.22]);

    this.headGroup.position.set(0, 3.2, -0.5);
    this.rider.add(this.headGroup);
    addMesh(this.headGroup, new THREE.SphereGeometry(0.35, 24, 18), feather, [0, 0, 0], [0.96, 1, 1.12]);
    const blushMat = std(0xffb7a7, 0.8);
    for (const side of [-1, 1]) {
      addMesh(this.headGroup, new THREE.SphereGeometry(0.115, 16, 12), feather, [side * 0.27, 0.09, -0.13]);
      addMesh(this.headGroup, new THREE.SphereGeometry(0.065, 14, 10), navyMat, [side * 0.33, 0.09, -0.16]);
      addMesh(this.headGroup, new THREE.SphereGeometry(0.024, 8, 8), feather, [side * 0.36, 0.12, -0.19], undefined, false);
      addMesh(this.headGroup, new THREE.SphereGeometry(0.075, 10, 8), blushMat, [side * 0.29, -0.06, -0.15], [0.35, 1, 1]);
    }
    // Captain cap with navy band and gold badge.
    addMesh(this.headGroup, new THREE.CylinderGeometry(0.36, 0.32, 0.12, 24), navyMat, [0, 0.31, 0.02]);
    addMesh(this.headGroup, new THREE.CylinderGeometry(0.41, 0.37, 0.14, 24), feather, [0, 0.41, 0.02]);
    addMesh(this.headGroup, new THREE.BoxGeometry(0.48, 0.04, 0.3), navyMat, [0, 0.3, -0.26]).rotation.x = -0.15;
    addMesh(this.headGroup, new THREE.SphereGeometry(0.055, 10, 8), goldMat, [0, 0.36, -0.33]);

    // Upper bill is a tapered wedge with a small coral hook; lower throat pouch tapers to meet the tip.
    const upperGeo = billPart([
      [-0.18, -0.005, 0.205, 0.1], [-0.62, 0.002, 0.17, 0.078], [-1.12, -0.012, 0.115, 0.052],
      [-1.6, -0.034, 0.052, 0.03], [-1.86, -0.062, 0.012, 0.014],
    ], PALETTE.beak);
    const billVertexMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.48 });
    this.materials.push(billVertexMat);
    addMesh(this.headGroup, upperGeo, billVertexMat);

    addMesh(this.headGroup, new THREE.ConeGeometry(0.038, 0.18, 10), tipMat, [0, -0.075, -1.86]).rotation.x = -Math.PI / 2 - 0.24;
    this.pouchPivot.position.set(0, -0.07, -0.22);
    this.headGroup.add(this.pouchPivot);
    const pouchGeo = billPart([
      [0.04, -0.035, 0.16, 0.06], [-0.38, -0.095, 0.205, 0.12], [-0.85, -0.105, 0.175, 0.11],
      [-1.28, -0.065, 0.095, 0.06], [-1.58, -0.02, 0.018, 0.02],
    ], PALETTE.pouch);
    addMesh(this.pouchPivot, pouchGeo, billVertexMat);
    this.mouthMesh = addMesh(this.pouchPivot, new THREE.BoxGeometry(0.28, 0.025, 1.25), std(0xc94d3b, 0.72), [0, -0.035, -0.7], undefined, false);
    this.mouthMesh.visible = false;

    // Orange legs emerge outside the belly silhouette and bend at a visible knee to the pedals.
    const legGeo = new THREE.CylinderGeometry(0.058, 0.068, 1, 10);
    const strapMat = std(0x244b5a, 0.75);
    for (const side of [-1, 1]) {
      const thigh = addMesh(this.lean, legGeo, orangeMat);
      const shin = addMesh(this.lean, legGeo, orangeMat);
      const kneeJoint = addMesh(this.lean, new THREE.SphereGeometry(0.082, 12, 10), orangeMat);
      const foot = new THREE.Group();
      addMesh(foot, new THREE.SphereGeometry(0.21, 16, 10), orangeMat, [0, 0, -0.06], [1.05, 0.23, 1.3]);
      // Three small toe tips make the webbed pelican foot silhouette obvious from the side.
      for (const tx of [-0.12, 0, 0.12]) {
        addMesh(foot, new THREE.ConeGeometry(0.045, 0.15, 6), orangeMat, [tx, -0.005, -0.27], undefined, false).rotation.x = -Math.PI / 2;
      }
      // Dark pedal sandal strap contrasts with the orange webbed foot.
      addMesh(foot, new THREE.BoxGeometry(0.38, 0.055, 0.085), strapMat, [0, 0.04, -0.03], undefined, false);
      this.lean.add(foot);
      this.legs.push({ hip: v(side * 0.45, 1.49, 0.42), knee: v(0, 0, 0), thigh, shin, kneeJoint, foot, side });
    }
  }

  triggerChomp(): void {
    this.chompTimer = 0.24;
  }

  pedalMetrics(): { angle: number; maxOffset: number } {
    let maxOffset = 0;
    for (const leg of this.legs) {
      const a = leg.side > 0 ? this.crankAngle : this.crankAngle + Math.PI;
      const expectedZ = 0.38 + Math.sin(a) * 0.32;
      const dx = leg.foot.position.x - leg.side * 0.48;
      const dz = leg.foot.position.z - expectedZ;
      maxOffset = Math.max(maxOffset, Math.hypot(dx, dz));
    }
    return { angle: this.crankAngle, maxOffset: +maxOffset.toFixed(4) };
  }

  private placeBar(mesh: THREE.Mesh, a: THREE.Vector3, b: THREE.Vector3): void {
    _dir.subVectors(b, a);
    const len = _dir.length();
    _mid.addVectors(a, b).multiplyScalar(0.5);
    mesh.position.copy(_mid);
    mesh.quaternion.setFromUnitVectors(UP, _dir.normalize());
    mesh.scale.set(1, len, 1);
  }

  update(p: RiderPose): void {
    const { dt, time, speed, steer } = p;
    this.root.position.y = p.jumpY;
    this.wheelSpin -= (speed * dt) / 0.56;
    this.crankAngle -= speed * dt * 0.4;
    for (const w of this.wheels) w.rotation.x = this.wheelSpin;

    const targetLean = p.gameover ? 1.25 : -steer * 0.32 + Math.sin(time * 23) * p.wobble * 0.12;
    this.lean.rotation.z += (targetLean - this.lean.rotation.z) * Math.min(1, dt * 12);
    this.lean.rotation.x = p.grounded ? Math.sin(time * 16) * Math.min(speed / 30, 1) * 0.012 : -0.12;
    this.frontAssembly.rotation.y = -steer * 0.36 + (p.wobble > 0 ? Math.sin(time * 19) * 0.2 * p.wobble : 0);

    this.crankR.rotation.x = this.crankAngle;
    this.crankL.rotation.x = this.crankAngle + Math.PI;
    // Pedal platforms stay horizontal under the feet instead of tipping with the crank arm.
    if (this.pedalPlatforms[0]) this.pedalPlatforms[0].rotation.x = -this.crankAngle;
    if (this.pedalPlatforms[1]) this.pedalPlatforms[1].rotation.x = -(this.crankAngle + Math.PI);
    const bob = p.grounded ? Math.sin(this.crankAngle * 2) * 0.04 * Math.min(1, speed / 16) : 0.06;
    this.bodyGroup.position.y = 2.02 + bob - (p.surging ? 0.1 : 0);
    this.bodyGroup.rotation.x = p.surging ? -0.22 : -0.04;
    this.headGroup.position.y = 3.2 + bob * 0.6 + (p.title ? Math.sin(time * 1.4) * 0.03 : 0);
    this.headGroup.rotation.x = (p.surging ? 0.18 : 0) + Math.sin(time * 2.2) * 0.025;
    this.headGroup.rotation.y = p.title ? Math.sin(time * 0.65) * 0.26 : steer * 0.12;

    if (this.chompTimer > 0) this.chompTimer = Math.max(0, this.chompTimer - dt);
    const idleOpen = p.title ? Math.max(0, Math.sin(time * 0.9) - 0.93) * 9 : 0;
    const chompOpen = this.chompTimer > 0 ? Math.sin((this.chompTimer / 0.24) * Math.PI) * 0.58 : 0;
    const open = p.surging ? 0.72 + Math.sin(time * 17) * 0.07 : Math.max(idleOpen, chompOpen, p.gameover ? 0.62 : 0);
    this.pouchPivot.rotation.x = -open;
    if (this.mouthMesh) this.mouthMesh.visible = open > 0.12;

    const wingSpread = p.surging ? 0.95 + Math.sin(time * 22) * 0.25 : p.grounded ? 0.12 + Math.abs(steer) * 0.35 : 0.85;
    this.leftWing.rotation.z = wingSpread + (p.title ? Math.sin(time * 1.6) * 0.06 : 0);
    this.rightWing.rotation.z = -wingSpread - (p.title ? Math.sin(time * 1.6) * 0.06 : 0);
    this.leftWing.rotation.x = p.surging ? -0.45 + Math.sin(time * 22) * 0.18 : 0.05;
    this.rightWing.rotation.x = this.leftWing.rotation.x;

    this.scarfTailA.rotation.y = Math.sin(time * 9) * 0.25 + steer * 0.25;
    this.scarfTailA.rotation.x = -0.2 - Math.min(speed / 45, 0.65) + Math.sin(time * 13) * 0.12;
    this.scarfTailA2.rotation.y = Math.cos(time * 10.7) * 0.32;
    this.scarfTailA2.rotation.x = this.scarfTailA.rotation.x - 0.15;

    for (const leg of this.legs) {
      const a = leg.side > 0 ? this.crankAngle : this.crankAngle + Math.PI;
      const pedalY = 0.72 + Math.cos(a) * 0.32;
      const pedalZ = 0.38 + Math.sin(a) * 0.32;
      _foot.set(leg.side * 0.5, pedalY + 0.068, pedalZ);
      _ankle.set(leg.side * 0.5, pedalY + 0.145, pedalZ + 0.09);
      leg.foot.position.copy(_foot);
      leg.foot.rotation.set(Math.sin(a) * 0.1, steer * 0.12, 0);
      leg.knee.set(leg.side * 0.53, (leg.hip.y + _ankle.y) * 0.5 + 0.13, (leg.hip.z + _ankle.z) * 0.5 - 0.37);
      leg.kneeJoint.position.copy(leg.knee);
      this.placeBar(leg.thigh, leg.hip, leg.knee);
      this.placeBar(leg.shin, leg.knee, _ankle);
    }

    this.shield.visible = p.invulnerable > 0 && !p.gameover;
    if (this.shield.visible) {
      (this.shield.material as THREE.MeshBasicMaterial).opacity = 0.12 + Math.sin(time * 20) * 0.06;
      this.shield.rotation.y += dt * 2;
    }
    this.surgeRing.visible = p.surging;
    if (p.surging) {
      this.surgeRing.rotation.z = time * 3;
      this.surgeRing.scale.setScalar(1 + Math.sin(time * 14) * 0.08);
    }
    this.shadow.position.x = this.root.position.x;
    this.shadow.position.z = this.root.position.z - 0.05;
    const shadowScale = Math.max(0.45, 1 - p.jumpY * 0.1);
    this.shadow.scale.setScalar(shadowScale);
    (this.shadow.material as THREE.MeshBasicMaterial).opacity = 0.28 * shadowScale;
  }

  dispose(scene: THREE.Scene): void {
    scene.remove(this.root);
    scene.remove(this.shadow);
    const geos = new Set<THREE.BufferGeometry>();
    this.root.traverse((o) => { if (o instanceof THREE.Mesh) geos.add(o.geometry); });
    geos.add(this.shadow.geometry);
    for (const g of geos) g.dispose();
    (this.shadow.material as THREE.Material).dispose();
    (this.shield.material as THREE.Material).dispose();
    (this.surgeRing.material as THREE.Material).dispose();
    for (const m of this.materials) m.dispose();
  }
}
