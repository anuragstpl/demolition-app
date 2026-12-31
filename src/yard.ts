// The demolition yard: the building as concrete columns, floor slabs and facade panels in a
// physics world (Rapier), the lot with its painted edge, the neighbours and the street, the
// charges, the blast, the dust, and a slow-motion replay of the collapse.
import * as THREE from "three";
import RAPIER from "@dimforge/rapier3d-compat";

export interface JobDef {
  n: number;
  name: string;
  style: "brick" | "concrete" | "office" | "warehouse" | "carpark";
  time: "morning" | "noon" | "golden" | "dusk";
  nx: number;
  nz: number;
  floors: number;
  bay: number;
  storey: number;
  charges: number;
  left: number;
  right: number;
  back: number;
  left_floors: number;
  right_floors: number;
  in_lot: number;
  fling: number;
  tower: boolean;
}

export interface Outcome {
  /** The highest piece left, as a share of the old roof. */
  height: number;
  /** The share of the rubble (by volume) inside the lot. */
  inLot: number;
  /** Neighbour blocks that were struck. */
  hits: number;
}

export interface YardEvents {
  boom(order: number, sx: number, sy: number): void;
  hit(sx: number, sy: number): void;
  settled(o: Outcome): void;
}

let ready: Promise<unknown> | null = null;
/** Starts the physics engine (once). */
export function initPhysics(): Promise<unknown> {
  return (ready ??= RAPIER.init());
}

const SKY = {
  morning: { top: "#7FB6E8", low: "#F6E3C8", fog: "#E9E0D0", light: "#FFF1DC", sun: [-0.6, 0.55] },
  noon: { top: "#4F9BE0", low: "#CFE6F5", fog: "#D7E6EE", light: "#FFFFFF", sun: [0.3, 0.95] },
  golden: { top: "#6F8FC8", low: "#FFC98F", fog: "#F2CFA6", light: "#FFD7A0", sun: [0.8, 0.35] },
  dusk: { top: "#2D3F72", low: "#F09A6E", fog: "#9C7F86", light: "#FFB385", sun: [-0.9, 0.22] },
} as const;

const KIND = { col: 0, tile: 1, panel: 2, frag: 3, nb: 4 } as const;
const OVER = 0.52; // slab overhang beyond the outer columns (clear of the columns behind the facade)
const SLAB = 0.32; // slab thickness
const COLW = 0.5; // column width
const PT = 0.22; // facade panel thickness
const STEP = 1 / 60;

interface Piece {
  body: RAPIER.RigidBody | null;
  kind: number;
  mesh: THREE.InstancedMesh;
  idx: number;
  size: THREE.Vector3;
  vol: number;
  floor: number;
  gone: boolean;
  p0: THREE.Vector3;
  q0: THREE.Quaternion;
  hit?: boolean;
  /** The plant room on the roof: it rides down on top of the rubble, so it isn't measured. */
  roof?: boolean;
}

interface Dust {
  p: THREE.Vector3;
  v: THREE.Vector3;
  life: number;
  max: number;
  s0: number;
  s1: number;
  a: number;
}

type Rec = { f: number; k: "boom" | "dust"; x: number; y: number; z: number; n: number; s: number };

// ---- textures -------------------------------------------------------------------------------

function canvasTex(w: number, h: number, draw: (c: CanvasRenderingContext2D) => void): THREE.CanvasTexture {
  const cv = document.createElement("canvas");
  cv.width = w;
  cv.height = h;
  draw(cv.getContext("2d")!);
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

function speckle(c: CanvasRenderingContext2D, w: number, h: number, n: number, dark: string, light: string): void {
  for (let i = 0; i < n; i++) {
    c.fillStyle = Math.random() < 0.5 ? dark : light;
    c.globalAlpha = 0.08 + Math.random() * 0.12;
    c.fillRect(Math.random() * w, Math.random() * h, 1 + Math.random() * 3, 1 + Math.random() * 3);
  }
  c.globalAlpha = 1;
}

function facade(style: JobDef["style"], dusk: boolean): THREE.CanvasTexture {
  return canvasTex(256, 256, (c) => {
    const glass = (x: number, y: number, w: number, h: number) => {
      const lit = dusk && Math.random() < 0.45;
      const g = c.createLinearGradient(x, y, x + w, y + h);
      g.addColorStop(0, lit ? "#FFD98A" : "#4C6E8E");
      g.addColorStop(1, lit ? "#F2B65A" : "#2E4660");
      c.fillStyle = g;
      c.fillRect(x, y, w, h);
      c.fillStyle = "rgba(255,255,255,0.18)";
      c.fillRect(x + 4, y + 4, w * 0.3, h - 8);
    };
    if (style === "brick") {
      c.fillStyle = "#A9573F";
      c.fillRect(0, 0, 256, 256);
      c.strokeStyle = "rgba(60,25,15,0.35)";
      c.lineWidth = 1.5;
      for (let y = 0; y < 256; y += 10) {
        c.beginPath();
        c.moveTo(0, y);
        c.lineTo(256, y);
        c.stroke();
        for (let x = (y / 10) % 2 ? 0 : 12; x < 256; x += 24) {
          c.beginPath();
          c.moveTo(x, y);
          c.lineTo(x, y + 10);
          c.stroke();
        }
      }
      speckle(c, 256, 256, 500, "#5a2a1c", "#e7a383");
      for (const x of [38, 146]) {
        c.fillStyle = "#EFE3CF";
        c.fillRect(x - 8, 50, 88, 140);
        glass(x, 58, 72, 124);
        c.fillStyle = "#EFE3CF";
        c.fillRect(x + 33, 58, 6, 124);
        c.fillRect(x - 12, 186, 96, 12);
      }
    } else if (style === "concrete") {
      c.fillStyle = "#CFC9BD";
      c.fillRect(0, 0, 256, 256);
      speckle(c, 256, 256, 900, "#6f6a60", "#ffffff");
      c.fillStyle = "#B7B0A3";
      c.fillRect(0, 190, 256, 66);
      glass(14, 62, 228, 112);
      c.fillStyle = "#CFC9BD";
      for (const x of [84, 170]) c.fillRect(x, 62, 6, 112);
      c.fillStyle = "rgba(0,0,0,0.12)";
      c.fillRect(0, 174, 256, 6);
    } else if (style === "office") {
      glass(0, 0, 256, 196);
      c.fillStyle = "#D7DEE4";
      for (const x of [0, 62, 126, 190, 250]) c.fillRect(x, 0, 6, 256);
      c.fillStyle = "#9AAAB8";
      c.fillRect(0, 196, 256, 60);
      c.fillStyle = "#D7DEE4";
      c.fillRect(0, 192, 256, 8);
    } else if (style === "warehouse") {
      c.fillStyle = "#5F8E7C";
      c.fillRect(0, 0, 256, 256);
      for (let x = 0; x < 256; x += 12) {
        c.fillStyle = "rgba(255,255,255,0.16)";
        c.fillRect(x, 0, 4, 256);
        c.fillStyle = "rgba(0,0,0,0.16)";
        c.fillRect(x + 7, 0, 3, 256);
      }
      speckle(c, 256, 256, 400, "#2b3f36", "#cde4d8");
      c.fillStyle = "#2F4A40";
      c.fillRect(40, 40, 176, 46);
      glass(46, 46, 164, 34);
    } else {
      c.fillStyle = "#C9C4BA";
      c.fillRect(0, 0, 256, 256);
      speckle(c, 256, 256, 900, "#6f6a60", "#ffffff");
      c.fillStyle = "#E3B23C";
      c.fillRect(0, 108, 256, 22);
      c.fillStyle = "#2F2F2F";
      for (let x = -20; x < 276; x += 40) {
        c.beginPath();
        c.moveTo(x, 130);
        c.lineTo(x + 20, 108);
        c.lineTo(x + 34, 108);
        c.lineTo(x + 14, 130);
        c.fill();
      }
    }
  });
}

function concrete(tint = "#C4BEB3"): THREE.CanvasTexture {
  return canvasTex(128, 128, (c) => {
    c.fillStyle = tint;
    c.fillRect(0, 0, 128, 128);
    speckle(c, 128, 128, 700, "#5d584f", "#ffffff");
  });
}

function homes(wall: string, dusk: boolean): THREE.CanvasTexture {
  return canvasTex(256, 128, (c) => {
    c.fillStyle = wall;
    c.fillRect(0, 0, 256, 128);
    speckle(c, 256, 128, 300, "#000000", "#ffffff");
    for (const x of [22, 104, 186]) {
      const lit = dusk && Math.random() < 0.5;
      c.fillStyle = "#FFFFFF";
      c.fillRect(x - 4, 26, 56, 70);
      c.fillStyle = lit ? "#FFD27A" : "#4D6A86";
      c.fillRect(x, 30, 48, 62);
      c.fillStyle = "#FFFFFF";
      c.fillRect(x + 22, 30, 4, 62);
      c.fillStyle = "rgba(0,0,0,0.18)";
      c.fillRect(x - 6, 96, 60, 6);
    }
  });
}

const lotRadius = (y: Yard) => Math.max(y.lotW, y.lotD) * 1.5 + 14;

// ---- the yard -------------------------------------------------------------------------------

export class Yard {
  renderer: THREE.WebGLRenderer;
  scene = new THREE.Scene();
  camera = new THREE.PerspectiveCamera(46, 1, 0.3, 900);
  job!: JobDef;
  world: RAPIER.World | null = null;
  phase: "plan" | "blast" | "done" | "replay" = "plan";
  /** Column numbers (floor by floor, back row first) in firing order. */
  charges: number[] = [];
  /** The floor shown in the cut-away plan, or -1 for the whole building. */
  floor = -1;
  /** Title: no planning, the camera drifts round the building. */
  idle = false;
  /** How many times its everyday load a column takes before it gives way. */
  strength = 3;
  /** Tests: run the physics four times as fast. */
  turbo = false;
  yaw = 0.62;
  pitch = 0.36;
  private pitchNow = 0.36;
  private pieces: Piece[] = [];
  private cols: Piece[] = [];
  private byCollider = new Map<number, Piece>();
  private queue: RAPIER.EventQueue | null = null;
  private colMesh!: THREE.InstancedMesh;
  private tileMesh!: THREE.InstancedMesh;
  private panelMesh!: THREE.InstancedMesh;
  private fragMesh!: THREE.InstancedMesh;
  private nbMesh!: THREE.InstancedMesh;
  private markers = new Map<number, THREE.Group>();
  private group = new THREE.Group();
  private disposables: Array<{ dispose(): void }> = [];
  private lot = { x0: 0, x1: 0, z0: 0, z1: 0 };
  private height = 0;
  private acc = 0;
  private simT = 0;
  private schedule: Array<{ t: number; col: number; order: number }> = [];
  private lastBoom = 0;
  private calm = 0;
  private fragsUsed = 0;
  private colsUsed = 0;
  private seed = 1;
  private firstBoom = -1;
  /** Crush events while settling, before any charge (for tests: should stay 0). */
  earlyCrush = 0;
  private panelsUsed = 0;
  private tilesUsed = 0;
  private breaking: Piece[] = [];
  private shake = 0;
  private flash!: THREE.PointLight;
  private flashT = 0;
  private dust!: THREE.Points;
  private dustData: Dust[] = [];
  private frames: Float32Array[] = [];
  private recs: Rec[] = [];
  private replayT = 0;
  private replayEv = 0;
  private replayDone: (() => void) | null = null;
  private camR = 30;
  private camTarget = new THREE.Vector3();
  private camGoal = new THREE.Vector3();
  private t = 0;
  private ro: ResizeObserver;
  private m4 = new THREE.Matrix4();
  private zero = new THREE.Matrix4().makeScale(0, 0, 0);
  private v3 = new THREE.Vector3();
  private q = new THREE.Quaternion();
  private ray = new THREE.Raycaster();
  private panelMat!: THREE.MeshLambertMaterial;
  private sun!: THREE.DirectionalLight;

  constructor(private canvas: HTMLCanvasElement, private ev: YardEvents) {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: "high-performance" });
    this.renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.scene.add(this.group);
    this.makeDust();
    this.ro = new ResizeObserver(() => this.fit());
    this.ro.observe(canvas);
    this.fit();
  }

  private fit(): void {
    const r = this.canvas.getBoundingClientRect();
    const w = Math.max(1, r.width);
    const h = Math.max(1, r.height);
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.fov = w / h < 0.6 ? 54 : 44;
    this.camera.updateProjectionMatrix();
    const mat = this.dust?.material as THREE.ShaderMaterial | undefined;
    if (mat) mat.uniforms.scale.value = (h * this.renderer.getPixelRatio()) / (2 * Math.tan((this.camera.fov * Math.PI) / 360));
  }

  private makeDust(): void {
    const n = 700;
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.BufferAttribute(new Float32Array(n * 3), 3));
    g.setAttribute("size", new THREE.BufferAttribute(new Float32Array(n), 1));
    g.setAttribute("alpha", new THREE.BufferAttribute(new Float32Array(n), 1));
    const mat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      uniforms: { color: { value: new THREE.Color("#D9CDB8") }, scale: { value: 600 } },
      vertexShader:
        "attribute float size; attribute float alpha; uniform float scale; varying float vA; void main(){ vA = alpha; vec4 mv = modelViewMatrix*vec4(position,1.0); gl_PointSize = size*scale/max(0.1,-mv.z); gl_Position = projectionMatrix*mv; }",
      fragmentShader:
        "uniform vec3 color; varying float vA; void main(){ vec2 d = gl_PointCoord-0.5; float r = length(d); if (r > 0.5) discard; float a = vA*smoothstep(0.5,0.05,r); gl_FragColor = vec4(color*(0.86+0.14*(0.5-d.y)), a); }",
    });
    this.dust = new THREE.Points(g, mat);
    this.dust.frustumCulled = false;
    this.dust.renderOrder = 5;
    this.scene.add(this.dust);
    for (let i = 0; i < n; i++) this.dustData.push({ p: new THREE.Vector3(0, -99, 0), v: new THREE.Vector3(), life: 0, max: 1, s0: 1, s1: 2, a: 0.6 });
    this.flash = new THREE.PointLight("#FFB25C", 0, 18, 1.6);
    this.scene.add(this.flash);
  }

  // ---- building the scene ------------------------------------------------------------------

  /** Builds the job: the lot, the neighbours, the street and the building, all at rest. */
  load(job: JobDef): void {
    this.job = job;
    this.phase = "plan";
    this.charges = [];
    this.floor = -1;
    this.schedule = [];
    this.simT = this.acc = this.calm = this.fragsUsed = 0;
    this.frames = [];
    this.recs = [];
    for (const d of this.dustData) d.life = 0;
    for (const m of this.markers.values()) this.group.remove(m);
    this.markers.clear();
    for (const d of this.disposables) d.dispose();
    this.disposables = [];
    this.group.clear();
    this.pieces = [];
    this.cols = [];
    this.byCollider.clear();
    this.queue?.free();
    this.world?.free();
    this.world = new RAPIER.World({ x: 0, y: -9.81, z: 0 });
    this.world.timestep = STEP;
    this.world.numSolverIterations = 5;
    this.queue = new RAPIER.EventQueue(true);
    const dusk = job.time === "dusk";
    this.setting(job, dusk);
    this.building(job, dusk);
    this.neighbours(job, dusk);
    const W = (job.nx - 1) * job.bay + 2 * OVER;
    this.height = job.floors * job.storey;
    this.camR = Math.max(this.height * 1.55, W * 2.1, 22) + 6;
    this.camTarget.set(0, this.height * 0.42, 0);
    this.camGoal.copy(this.camTarget);
    this.sync();
    this.refreshPlan();
  }

  /** A seeded random number, so the same plan brings the same building down the same way. */
  private rnd(): number {
    this.seed = (this.seed * 16807) % 2147483647;
    return (this.seed - 1) / 2147483646;
  }

  private add<T extends { dispose(): void }>(x: T): T {
    this.disposables.push(x);
    return x;
  }

  private setting(job: JobDef, dusk: boolean): void {
    const sky = SKY[job.time];
    this.scene.fog = new THREE.Fog(sky.fog, 80, 300);
    const skyMat = this.add(
      new THREE.ShaderMaterial({
        side: THREE.BackSide,
        depthWrite: false,
        fog: false,
        uniforms: { top: { value: new THREE.Color(sky.top) }, low: { value: new THREE.Color(sky.low) } },
        vertexShader: "varying vec3 vW; void main(){ vec4 w = modelMatrix*vec4(position,1.0); vW = w.xyz; gl_Position = projectionMatrix*viewMatrix*w; }",
        fragmentShader: "uniform vec3 top; uniform vec3 low; varying vec3 vW; void main(){ float h = normalize(vW - cameraPosition).y; gl_FragColor = vec4(mix(low, top, smoothstep(-0.05, 0.55, h)), 1.0); }",
      }),
    );
    const skyMesh = new THREE.Mesh(this.add(new THREE.SphereGeometry(500, 32, 16)), skyMat);
    this.group.add(skyMesh);
    this.group.add(new THREE.HemisphereLight("#FFFFFF", "#8F8270", dusk ? 1.1 : 1.45));
    const sun = new THREE.DirectionalLight(sky.light, dusk ? 1.5 : 1.9);
    sun.position.set(sky.sun[0] * 40, 18 + sky.sun[1] * 40, 26);
    sun.castShadow = true;
    sun.shadow.mapSize.set(1024, 1024);
    const sc = sun.shadow.camera;
    sc.left = sc.bottom = -34;
    sc.right = sc.top = 34;
    sc.near = 1;
    sc.far = 140;
    sun.shadow.bias = -0.0008;
    sun.shadow.normalBias = 0.03;
    this.sun = sun;
    this.group.add(sun, sun.target);

    const nx = job.nx - 1;
    const nz = job.nz - 1;
    const hw = (nx * job.bay) / 2 + OVER;
    const hd = (nz * job.bay) / 2 + OVER;
    this.lot = { x0: -hw - job.left, x1: hw + job.right, z0: -hd - job.back, z1: hd + 1.4 };
    const L = this.lot;
    const flat = (w: number, d: number, mat: THREE.Material, x: number, z: number, y = 0) => {
      const m = new THREE.Mesh(this.add(new THREE.PlaneGeometry(w, d)), mat);
      m.rotation.x = -Math.PI / 2;
      m.position.set(x, y, z);
      m.receiveShadow = true;
      this.group.add(m);
      return m;
    };
    const grass = this.add(new THREE.MeshLambertMaterial({ color: dusk ? "#5F6A57" : "#8EA07E" }));
    flat(700, 700, grass, 0, 0, -0.03);
    const dirtTex = this.add(
      canvasTex(256, 256, (c) => {
        c.fillStyle = "#A88E70";
        c.fillRect(0, 0, 256, 256);
        speckle(c, 256, 256, 2200, "#5b4630", "#e2cdb0");
        c.strokeStyle = "rgba(70,50,30,0.25)";
        c.lineWidth = 6;
        for (let i = 0; i < 4; i++) {
          c.beginPath();
          c.moveTo(0, 40 + i * 60);
          c.bezierCurveTo(90, 20 + i * 60, 160, 80 + i * 60, 256, 50 + i * 60);
          c.stroke();
        }
      }),
    );
    dirtTex.wrapS = dirtTex.wrapT = THREE.RepeatWrapping;
    dirtTex.repeat.set((L.x1 - L.x0) / 8, (L.z1 - L.z0) / 8);
    flat(L.x1 - L.x0, L.z1 - L.z0, this.add(new THREE.MeshLambertMaterial({ map: dirtTex })), (L.x0 + L.x1) / 2, (L.z0 + L.z1) / 2, 0.005);
    // the painted lot edge
    const edge = this.add(new THREE.MeshBasicMaterial({ color: "#FF8A1F" }));
    const bar = (x: number, z: number, w: number, d: number) => {
      const m = new THREE.Mesh(this.add(new THREE.BoxGeometry(w, 0.04, d)), edge);
      m.position.set(x, 0.02, z);
      this.group.add(m);
    };
    bar((L.x0 + L.x1) / 2, L.z0, L.x1 - L.x0, 0.22);
    bar((L.x0 + L.x1) / 2, L.z1, L.x1 - L.x0, 0.22);
    bar(L.x0, (L.z0 + L.z1) / 2, 0.22, L.z1 - L.z0);
    bar(L.x1, (L.z0 + L.z1) / 2, 0.22, L.z1 - L.z0);
    // pavement, then the street
    const pave = this.add(
      canvasTex(128, 128, (c) => {
        c.fillStyle = "#BDB5A8";
        c.fillRect(0, 0, 128, 128);
        c.strokeStyle = "rgba(0,0,0,0.18)";
        for (let i = 0; i <= 128; i += 32) {
          c.beginPath();
          c.moveTo(i, 0);
          c.lineTo(i, 128);
          c.moveTo(0, i);
          c.lineTo(128, i);
          c.stroke();
        }
      }),
    );
    pave.wrapS = pave.wrapT = THREE.RepeatWrapping;
    pave.repeat.set(60, 1);
    flat(240, 3, this.add(new THREE.MeshLambertMaterial({ map: pave })), 0, L.z1 + 1.5, 0.01);
    const road = this.add(
      canvasTex(256, 64, (c) => {
        c.fillStyle = "#56595E";
        c.fillRect(0, 0, 256, 64);
        speckle(c, 256, 64, 600, "#2b2d30", "#8a8d92");
        c.fillStyle = "#EDE6D6";
        for (let x = 0; x < 256; x += 64) c.fillRect(x, 30, 34, 4);
      }),
    );
    road.wrapS = THREE.RepeatWrapping;
    road.repeat.set(24, 1);
    flat(240, 8, this.add(new THREE.MeshLambertMaterial({ map: road })), 0, L.z1 + 7, 0.01);
    // site hoarding along the front, with a gap for the gate
    const hoard = this.add(new THREE.MeshLambertMaterial({ color: "#2F6FB6" }));
    const box = this.add(new THREE.BoxGeometry(1, 1, 1));
    for (let x = L.x0 + 0.2; x < L.x1 - 0.2; x += 2.05) {
      if (Math.abs(x - (L.x0 + L.x1) / 2) < 2.2) continue;
      const m = new THREE.Mesh(box, hoard);
      m.scale.set(2, 1.1, 0.08);
      m.position.set(x + 1, 0.55, L.z1 + 0.25);
      m.castShadow = true;
      this.group.add(m);
    }
    // the crew's truck on the street and a few parked cars
    const paint = (c: string) => this.add(new THREE.MeshLambertMaterial({ color: c }));
    const vehicle = (x: number, z: number, body: string, len: number) => {
      const g = new THREE.Group();
      const b = new THREE.Mesh(box, paint(body));
      b.scale.set(len, 0.9, 1.7);
      b.position.y = 0.75;
      const t = new THREE.Mesh(box, paint("#2C3440"));
      t.scale.set(len * 0.5, 0.6, 1.5);
      t.position.set(-len * 0.08, 1.45, 0);
      b.castShadow = t.castShadow = true;
      g.add(b, t);
      g.position.set(x, 0, z);
      this.group.add(g);
    };
    vehicle(L.x0 - 9, L.z1 + 5, "#F2B019", 4.6);
    vehicle(L.x1 + 7, L.z1 + 9, "#C8473A", 3.8);
    vehicle(L.x1 + 13, L.z1 + 5, "#E9ECEF", 3.8);
    // the city beyond
    const far = [paint(dusk ? "#5C6273" : "#B7C2CC"), paint(dusk ? "#6B5E66" : "#D9CEBF"), paint(dusk ? "#4F5A67" : "#A9B4AA")];
    let seed = job.n * 97 + 13;
    const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    for (let i = 0; i < 26; i++) {
      const m = new THREE.Mesh(box, far[i % 3]);
      const hgt = 8 + rnd() * 26;
      m.scale.set(6 + rnd() * 6, hgt, 6 + rnd() * 6);
      const side = i % 2 ? 1 : -1;
      m.position.set(side * (L.x1 - L.x0 + 14 + rnd() * 60), hgt / 2, L.z0 - 6 - rnd() * 50);
      if (i % 5 === 0) m.position.set((rnd() - 0.5) * 50, hgt / 2, L.z0 - 14 - rnd() * 20);
      this.group.add(m);
    }
    // physics ground
    const ground = this.world!.createRigidBody(RAPIER.RigidBodyDesc.fixed().setTranslation(0, -1, 0));
    this.world!.createCollider(RAPIER.ColliderDesc.cuboid(300, 1, 300).setFriction(0.9), ground);
  }

  private instanced(count: number, mat: THREE.Material | THREE.Material[]): THREE.InstancedMesh {
    const m = new THREE.InstancedMesh(this.add(new THREE.BoxGeometry(1, 1, 1)), mat, Math.max(1, count));
    m.castShadow = true;
    m.receiveShadow = true;
    m.frustumCulled = false;
    m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    for (let i = 0; i < m.count; i++) m.setMatrixAt(i, this.zero);
    this.group.add(m);
    return m;
  }

  private piece(kind: number, mesh: THREE.InstancedMesh, idx: number, x: number, y: number, z: number, sx: number, sy: number, sz: number, floor: number, density: number): Piece {
    const body = this.world!.createRigidBody(
      RAPIER.RigidBodyDesc.dynamic().setTranslation(x, y, z).setSleeping(true).setLinearDamping(0.02).setAngularDamping(0.1),
    );
    const col = this.world!.createCollider(RAPIER.ColliderDesc.cuboid(sx / 2, sy / 2, sz / 2).setDensity(density).setFriction(0.85).setRestitution(0.02), body);
    if (kind === KIND.nb) col.setActiveEvents(RAPIER.ActiveEvents.COLLISION_EVENTS);
    if (kind === KIND.panel && floor >= 0) {
      // facade panels are not built to carry the floors: a slab landing on one breaks it
      col.setActiveEvents(RAPIER.ActiveEvents.CONTACT_FORCE_EVENTS);
      col.setContactForceEventThreshold(sx * sy * sz * density * 9.81 * 3.5);
    }
    const p: Piece = { body, kind, mesh, idx, size: new THREE.Vector3(sx, sy, sz), vol: sx * sy * sz, floor, gone: false, p0: new THREE.Vector3(x, y, z), q0: new THREE.Quaternion() };
    this.byCollider.set(col.handle, p);
    this.pieces.push(p);
    return p;
  }

  private building(job: JobDef, dusk: boolean): void {
    const { nx, nz, floors, bay, storey } = job;
    const xs = Array.from({ length: nx }, (_, i) => (i - (nx - 1) / 2) * bay);
    const zs = Array.from({ length: nz }, (_, i) => (i - (nz - 1) / 2) * bay);
    const ctex = this.add(concrete());
    const colMat = this.add(new THREE.MeshLambertMaterial({ map: ctex, color: "#FFFFFF" }));
    const tileMat = this.add(new THREE.MeshLambertMaterial({ map: this.add(concrete("#BDB7AC")) }));
    const ftex = this.add(facade(job.style, dusk));
    this.panelMat = this.add(new THREE.MeshLambertMaterial({ map: ftex, transparent: true, opacity: 1 }));
    const tilesPer = 1;
    const panelsPer = 2 * (nx - 1) + 2 * (nz - 1);
    const roof = job.style !== "carpark" && !job.tower ? 1 : 0;
    this.colMesh = this.instanced(nx * nz * floors * 4, colMat);
    this.tileMesh = this.instanced((tilesPer * floors) * 5 + roof, tileMat);
    this.panelMesh = this.instanced(panelsPer * floors * 4, this.panelMat);
    this.fragMesh = this.instanced(160, colMat);
    const white = new THREE.Color("#FFFFFF");
    for (let i = 0; i < this.colMesh.count; i++) this.colMesh.setColorAt(i, white);
    const carpark = job.style === "carpark";
    let ci = 0;
    let ti = 0;
    let pi = 0;
    const ext = (arr: number[], i: number, o: number) => [arr[i] - (i === 0 ? o : 0), arr[i + 1] + (i === arr.length - 2 ? o : 0)];
    for (let f = 0; f < floors; f++) {
      const y0 = f * storey;
      const ch = storey - SLAB;
      for (let iz = 0; iz < nz; iz++)
        for (let ix = 0; ix < nx; ix++) {
          const p = this.piece(KIND.col, this.colMesh, ci++, xs[ix], y0 + ch / 2, zs[iz], COLW, ch, COLW, f, 2.4);
          this.cols.push(p);
        }
      // one stiff floor plate over all the columns
      const pw = (nx - 1) * bay + 2 * OVER;
      const pd = (nz - 1) * bay + 2 * OVER;
      this.piece(KIND.tile, this.tileMesh, ti++, 0, y0 + ch + SLAB / 2, 0, pw, SLAB, pd, f, 2.4);
      // facade panels stand on the slab's edge (or the ground); a car park has low parapets
      // and an open ground floor
      if (carpark && f === 0) continue;
      const ph = carpark ? 1.05 : ch - 0.02;
      const py = y0 + ph / 2;
      const fz = (nz - 1) * bay * 0.5 + OVER - PT / 2;
      const fx = (nx - 1) * bay * 0.5 + OVER - PT / 2;
      for (let ix = 0; ix < nx - 1; ix++) {
        const [a, b] = ext(xs, ix, OVER);
        this.piece(KIND.panel, this.panelMesh, pi++, (a + b) / 2, py, fz, b - a, ph, PT, f, 1.4);
        this.piece(KIND.panel, this.panelMesh, pi++, (a + b) / 2, py, -fz, b - a, ph, PT, f, 1.4);
      }
      for (let iz = 0; iz < nz - 1; iz++) {
        const [c, d] = ext(zs, iz, OVER - PT - 0.01);
        this.piece(KIND.panel, this.panelMesh, pi++, fx, py, (c + d) / 2, PT, ph, d - c, f, 1.4);
        this.piece(KIND.panel, this.panelMesh, pi++, -fx, py, (c + d) / 2, PT, ph, d - c, f, 1.4);
      }
    }
    if (roof) {
      // a plant room on the roof
      const w = Math.min(bay * 0.9, 2.4);
      this.piece(KIND.tile, this.tileMesh, ti++, 0, floors * storey + 0.8, zs[0] + bay / 2, w, 1.6, w * 0.7, floors, 1.6).roof = true;
    }
    this.colsUsed = ci;
    this.tilesUsed = ti;
    this.panelsUsed = pi;
    this.colStrength(job);
  }

  /** Each column is made strong enough for the floors it carries (with a margin), so it
   * stands while the building stands but gives way when a floor comes down on it. */
  private colStrength(job: JobDef): void {
    const { nx, nz, floors } = job;
    const mass = new Array(floors + 1).fill(0);
    for (const p of this.pieces) if (p.kind !== KIND.nb && p.body && p.floor >= 0) mass[Math.min(p.floor, floors)] += p.body.mass();
    const above = (f: number) => mass.slice(f).reduce((a, b) => a + b, 0);
    // a floor plate cracks into four when a floor lands on it
    for (const p of this.pieces) {
      if (p.kind !== KIND.tile || p.roof || !p.body) continue;
      const c = p.body.collider(0);
      c.setActiveEvents(RAPIER.ActiveEvents.CONTACT_FORCE_EVENTS);
      c.setContactForceEventThreshold(((above(p.floor) * 9.81) / (nx * nz)) * 3.5 + p.body.mass() * 9.81 * 2);
    }
    // the floor plates are stiff, so each column carries about an even share
    this.cols.forEach((p) => {
      const load = (above(p.floor) * 9.81) / (nx * nz);
      const c = p.body!.collider(0);
      c.setActiveEvents(RAPIER.ActiveEvents.CONTACT_FORCE_EVENTS);
      c.setContactForceEventThreshold(load * this.strength + p.body!.mass() * 9.81 * 3);
    });
  }

  private neighbours(job: JobDef, dusk: boolean): void {
    const L = this.lot;
    const depth = L.z1 - L.z0 - Math.max(0, job.back - 3) - 1.2;
    const zc = L.z1 - 0.6 - depth / 2;
    const n = job.left_floors + job.right_floors;
    const walls = [this.add(homes("#E2CCA9", dusk)), this.add(homes("#B9CBD8", dusk))];
    const mats = walls.map((t) => this.add(new THREE.MeshLambertMaterial({ map: t })));
    this.nbMesh = this.instanced(Math.max(1, n), mats[0]);
    const mesh2 = this.instanced(Math.max(1, n), mats[1]);
    let a = 0;
    let b = 0;
    const W = 7;
    for (let f = 0; f < job.left_floors; f++) this.piece(KIND.nb, this.nbMesh, a++, L.x0 - W / 2 - 0.12, f * job.storey + job.storey / 2, zc, W, job.storey, depth, f, 2.4);
    for (let f = 0; f < job.right_floors; f++) this.piece(KIND.nb, mesh2, b++, L.x1 + W / 2 + 0.12, f * job.storey + job.storey / 2, zc, W, job.storey, depth, f, 2.4);
    this.nbMesh.count = Math.max(a, 0);
    mesh2.count = Math.max(b, 0);
    // their roofs, a thin slab on the top floor
    const roofMat = this.add(new THREE.MeshLambertMaterial({ color: dusk ? "#5B4A4A" : "#8C5A4A" }));
    const roofs = this.instanced(2, roofMat);
    let c = 0;
    if (job.left_floors) this.piece(KIND.nb, roofs, c++, L.x0 - W / 2 - 0.12, job.left_floors * job.storey + 0.13, zc, W + 0.3, 0.26, depth + 0.3, job.left_floors, 1.2);
    if (job.right_floors) this.piece(KIND.nb, roofs, c++, L.x1 + W / 2 + 0.12, job.right_floors * job.storey + 0.13, zc, W + 0.3, 0.26, depth + 0.3, job.right_floors, 1.2);
    roofs.count = Math.max(c, 0);
  }

  // ---- planning ------------------------------------------------------------------------------

  get lotW(): number {
    return this.lot.x1 - this.lot.x0;
  }

  get lotD(): number {
    return this.lot.z1 - this.lot.z0;
  }

  get columns(): number {
    return this.job.nx * this.job.nz;
  }

  colIndex(f: number, ix: number, iz: number): number {
    return f * this.columns + iz * this.job.nx + ix;
  }

  /** Adds a charge to a column, or takes it off. Returns false if no charges are left. */
  toggle(col: number, max: number): boolean {
    if (this.phase !== "plan") return false;
    const at = this.charges.indexOf(col);
    if (at >= 0) {
      this.charges.splice(at, 1);
    } else {
      if (this.charges.length >= max) return false;
      this.charges.push(col);
    }
    this.refreshPlan();
    return true;
  }

  clear(): void {
    this.charges = [];
    this.refreshPlan();
  }

  setFloor(f: number): void {
    this.floor = f;
    this.refreshPlan();
  }

  /** The column of the floor being planned under a point on the screen, or -1. */
  pick(clientX: number, clientY: number): number {
    if (this.floor < 0 || this.phase !== "plan") return -1;
    const r = this.canvas.getBoundingClientRect();
    const v = new THREE.Vector2(((clientX - r.left) / r.width) * 2 - 1, -((clientY - r.top) / r.height) * 2 + 1);
    this.ray.setFromCamera(v, this.camera);
    for (const h of this.ray.intersectObject(this.colMesh, false)) {
      if (h.instanceId === undefined) continue;
      const p = this.cols[h.instanceId];
      if (p && p.floor === this.floor && !p.gone) return h.instanceId;
    }
    return -1;
  }

  /** Whether a piece shows in the current cut-away plan. */
  private shown(p: Piece): boolean {
    if (this.phase !== "plan" || this.floor < 0 || p.kind === KIND.nb || p.kind === KIND.frag) return true;
    if (p.kind === KIND.tile) return p.floor < this.floor;
    return p.floor <= this.floor;
  }

  private refreshPlan(): void {
    const plan = this.phase === "plan" && !this.idle;
    this.panelMat.opacity = plan && this.floor >= 0 ? 0.32 : 1;
    this.panelMat.depthWrite = !(plan && this.floor >= 0);
    const base = new THREE.Color("#FFFFFF");
    const sel = new THREE.Color("#FFD35A");
    const red = new THREE.Color("#FF5A3C");
    this.cols.forEach((p, i) => {
      const c = this.charges.includes(i) ? red : plan && this.floor >= 0 && p.floor === this.floor ? sel : base;
      this.colMesh.setColorAt(i, c);
    });
    if (this.colMesh.instanceColor) this.colMesh.instanceColor.needsUpdate = true;
    // charge markers: a red band with its firing number
    for (const [col, m] of this.markers) {
      if (!this.charges.includes(col)) {
        this.group.remove(m);
        this.markers.delete(col);
      }
    }
    this.charges.forEach((col, k) => {
      let m = this.markers.get(col);
      if (m && m.userData.k !== k) {
        this.group.remove(m);
        this.markers.delete(col);
        m = undefined;
      }
      if (!m) {
        m = this.marker(k + 1);
        m.userData.k = k;
        const p = this.cols[col];
        m.position.set(p.p0.x, p.p0.y - p.size.y / 2 + 0.9, p.p0.z);
        this.markers.set(col, m);
        this.group.add(m);
      }
      m.visible = this.shown(this.cols[col]);
    });
    if (this.floor >= 0 && plan) this.camGoal.set(0, this.floor * this.job.storey + 1.2, 0);
    else this.camGoal.set(0, this.height * 0.42, 0);
    this.sync();
  }

  private marker(n: number): THREE.Group {
    const g = new THREE.Group();
    const band = new THREE.Mesh(this.add(new THREE.BoxGeometry(COLW + 0.12, 0.42, COLW + 0.12)), this.add(new THREE.MeshLambertMaterial({ color: "#E6402A", emissive: "#5A0E05" })));
    const tex = this.add(
      canvasTex(64, 64, (c) => {
        c.fillStyle = "#FFD23F";
        c.beginPath();
        c.arc(32, 32, 28, 0, Math.PI * 2);
        c.fill();
        c.lineWidth = 5;
        c.strokeStyle = "#2B2F36";
        c.stroke();
        c.fillStyle = "#2B2F36";
        c.font = "bold 36px sans-serif";
        c.textAlign = "center";
        c.textBaseline = "middle";
        c.fillText(String(n), 32, 34);
      }),
    );
    const s = new THREE.Sprite(this.add(new THREE.SpriteMaterial({ map: tex, depthTest: false })));
    s.scale.set(0.95, 0.95, 1);
    s.position.y = 0.85;
    s.renderOrder = 10;
    g.add(band, s);
    return g;
  }

  /** A plan that brings this building down tidily: more than half the ground-floor columns,
   * from the middle out and balanced, so the rest give way together and it drops straight
   * down. A tower loses its back row so it falls backward. Used by the tests and the hints. */
  autoPlan(max: number): number[] {
    const { nx, nz } = this.job;
    const cx = (nx - 1) / 2;
    const cz = (nz - 1) / 2;
    const order: Array<[number, number]> = [];
    for (let iz = 0; iz < nz; iz++)
      for (let ix = 0; ix < nx; ix++) {
        const d = Math.hypot(ix - cx, iz - cz) + (ix * 7 + iz * 3) * 0.001;
        const s = this.job.tower ? (iz === 0 ? ix : 10 + d) : d;
        order.push([s, this.colIndex(0, ix, iz)]);
      }
    order.sort((a, b) => a[0] - b[0]);
    return order.slice(0, max).map((o) => o[1]);
  }

  // ---- the blast -----------------------------------------------------------------------------

  detonate(): void {
    if (this.phase !== "plan" || !this.charges.length) return;
    this.phase = "blast";
    this.floor = -1;
    this.refreshPlan();
    // everything wakes now and settles its contacts for a moment before the first charge
    for (const q of this.pieces) if (q.kind !== KIND.nb && q.body) q.body.wakeUp();
    this.schedule = this.charges.map((col, k) => ({ t: 0.6 + k * 0.42, col, order: k }));
    this.simT = 0;
    this.acc = 0;
    this.calm = 0;
    this.lastBoom = 0;
    this.frames = [];
    this.recs = [];
    this.firstBoom = -1;
    this.seed = 1 + ((this.job.n * 7919 + this.charges.reduce((a, c, i) => a * 31 + c * (i + 1), 17)) % 2147483000);
  }

  private boom(col: number, order: number): void {
    const p = this.cols[col];
    if (!p || p.gone || !p.body) return;
    const t = p.body.translation();
    const c = new THREE.Vector3(t.x, t.y, t.z);
    this.world!.removeRigidBody(p.body);
    p.body = null;
    p.gone = true;
    const mk = this.markers.get(col);
    if (mk) {
      this.group.remove(mk);
      this.markers.delete(col);
    }
    const fling = this.job.fling;
    // chunks of the column
    for (let k = 0; k < 6 && this.fragsUsed < this.fragMesh.count; k++) {
      const s = 0.16 + this.rnd() * 0.16;
      const q = this.piece(KIND.frag, this.fragMesh, this.fragsUsed++, c.x + (this.rnd() - 0.5) * 0.4, c.y + (this.rnd() - 0.5) * p.size.y * 0.8, c.z + (this.rnd() - 0.5) * 0.4, s, s, s, p.floor, 2.4);
      const a = this.rnd() * Math.PI * 2;
      const sp = (2 + this.rnd() * 4) * fling;
      q.body!.setLinvel({ x: Math.cos(a) * sp, y: 1 + this.rnd() * 3, z: Math.sin(a) * sp }, true);
      q.body!.setAngvel({ x: this.rnd() * 8 - 4, y: this.rnd() * 8 - 4, z: this.rnd() * 8 - 4 }, true);
    }
    // the blast pushes what is close outward
    const R = 2.9;
    for (const q of this.pieces) {
      if (q.gone || !q.body || q.kind === KIND.frag || q.kind === KIND.tile || q.kind === KIND.nb) continue;
      const qt = q.body.translation();
      const d = Math.hypot(qt.x - c.x, qt.y - c.y, qt.z - c.z);
      if (d > R || d < 1e-3) continue;
      if (Math.abs(qt.y - c.y) > this.job.storey * 0.8) continue;
      const k = (1 - d / R) * 1.7 * fling * q.body.mass();
      const dir = new THREE.Vector3(qt.x - c.x, 0.3, qt.z - c.z).normalize();
      q.body.applyImpulse({ x: dir.x * k, y: dir.y * k, z: dir.z * k }, true);
    }
    this.puff(c.x, c.y, c.z, 34, 1.6, true);
    this.flash.position.copy(c);
    this.flashT = 0.3;
    this.shake = Math.min(1, this.shake + 0.55);
    this.lastBoom = this.simT;
    const s = this.toScreen(c);
    this.ev.boom(order, s.x, s.y);
  }

  /** A floor plate hit by the floor above cracks into four pieces that tip outward a little. */
  private crackPlate(p: Piece): void {
    if (!p.body || p.gone) return;
    const t = p.body.translation();
    const r = p.body.rotation();
    const lv = p.body.linvel();
    this.world!.removeRigidBody(p.body);
    p.body = null;
    p.gone = true;
    const q = new THREE.Quaternion(r.x, r.y, r.z, r.w);
    const { x: w, y: h, z: d } = p.size;
    const up = new THREE.Vector3(0, 1, 0);
    for (const [sx, sz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
      // uneven cracks: each piece is a little bigger or smaller
      const fx = 0.5 + (this.rnd() - 0.5) * 0.12;
      const fz = 0.5 + (this.rnd() - 0.5) * 0.12;
      const pw = w * (sx < 0 ? fx : 1 - fx) - 0.04;
      const pd = d * (sz < 0 ? fz : 1 - fz) - 0.04;
      const ox = sx < 0 ? -w / 2 + (pw + 0.04) / 2 : w / 2 - (pw + 0.04) / 2;
      const oz = sz < 0 ? -d / 2 + (pd + 0.04) / 2 : d / 2 - (pd + 0.04) / 2;
      const off = new THREE.Vector3(ox, 0, oz).applyQuaternion(q);
      const k = this.piece(KIND.tile, this.tileMesh, this.tilesUsed++, t.x + off.x, t.y + off.y, t.z + off.z, pw, h, pd, -1, 2.4);
      k.body!.setRotation(r, true);
      const out = new THREE.Vector3(off.x, 0, off.z).normalize();
      const sp = 0.35 * this.job.fling;
      k.body!.setLinvel({ x: lv.x + out.x * sp, y: lv.y, z: lv.z + out.z * sp }, true);
      const tip = new THREE.Vector3().crossVectors(up, out).multiplyScalar(-0.9 - this.rnd() * 0.6);
      k.body!.setAngvel({ x: tip.x, y: (this.rnd() - 0.5) * 0.4, z: tip.z }, true);
    }
    this.puff(t.x, t.y, t.z, 10, 1.8);
    this.shake = Math.min(1, this.shake + 0.15);
  }

  /** A facade panel with a floor on it, or a column hit far harder than it was built for, is
   * crushed: it turns into a few low chunks inside the space it stood in, so whatever it held
   * comes down onto the floor below. */
  private breakPiece(p: Piece): void {
    const col = p.kind === KIND.col;
    const mesh = col ? this.colMesh : this.panelMesh;
    const used = col ? this.colsUsed : this.panelsUsed;
    if (!p.body || p.gone || used + 2 > mesh.count) return;
    const t = p.body.translation();
    const r = p.body.rotation();
    const lv = p.body.linvel();
    this.world!.removeRigidBody(p.body);
    p.body = null;
    p.gone = true;
    if (col) this.markers.get(this.cols.indexOf(p))?.removeFromParent();
    const q = new THREE.Quaternion(r.x, r.y, r.z, r.w);
    const c0 = new THREE.Vector3(t.x, t.y, t.z);
    const { x: sx, y: sy, z: sz } = p.size;
    const along = sx >= sz; // a panel's length runs along x or z
    const len = along ? sx : sz;
    // two low chunks lying side by side where it stood (a column's spill toward the middle
    // of the building, away from the facade), so nothing above can rest on them for long
    const ch = Math.min(col ? 0.42 : 0.5, sy / 3 - 0.02);
    const inx = -Math.sign(t.x) || 1;
    const inz = -Math.sign(t.z) || 1;
    const spots: Array<[number, number, number, number]> = col
      ? [[inx * 0.2, inz * 0.2, 0.42, 0.42], [inx * 0.66, inz * 0.1, 0.42, 0.42]]
      : [-1, 1].map((k) => (along ? [(k * len) / 4, 0, len / 2 - 0.03, sz] : [0, (k * len) / 4, sx, len / 2 - 0.03]) as [number, number, number, number]);
    for (const [ox, oz, w, d] of spots) {
      const off = col ? new THREE.Vector3(ox, -sy / 2 + ch / 2 + 0.01, oz) : new THREE.Vector3(ox, -sy / 2 + ch / 2 + 0.01, oz).applyQuaternion(q);
      const c = c0.clone().add(off);
      const idx = col ? this.colsUsed++ : this.panelsUsed++;
      const k = this.piece(p.kind, mesh, idx, c.x, c.y, c.z, w, ch, d, -1, col ? 2.4 : 1.4);
      if (!col) k.body!.setRotation(r, true);
      const a2 = this.rnd() * Math.PI * 2;
      const sp = (col ? 0.6 : 0.35) * this.rnd() * this.job.fling;
      k.body!.setLinvel({ x: lv.x + Math.cos(a2) * sp, y: lv.y, z: lv.z + Math.sin(a2) * sp }, true);
      k.body!.setAngvel({ x: (this.rnd() - 0.5) * 4, y: (this.rnd() - 0.5) * 2, z: (this.rnd() - 0.5) * 4 }, true);
    }
    if (col || this.rnd() < 0.5) this.puff(t.x, t.y - sy * 0.3, t.z, col ? 6 : 3, 1.2);
  }

  private puff(x: number, y: number, z: number, n: number, size: number, boom = false, record = true): void {
    if (record && this.phase === "blast") this.recs.push({ f: this.frames.length, k: boom ? "boom" : "dust", x, y, z, n, s: size });
    let made = 0;
    for (const d of this.dustData) {
      if (d.life > 0) continue;
      const a = Math.random() * Math.PI * 2;
      const sp = boom ? 1.2 + Math.random() * 3.2 : 0.4 + Math.random() * 1.4;
      d.p.set(x + (Math.random() - 0.5) * 0.6, Math.max(0.2, y + (Math.random() - 0.5) * 0.6), z + (Math.random() - 0.5) * 0.6);
      d.v.set(Math.cos(a) * sp, (boom ? 0.6 : 0.3) + Math.random() * 0.8, Math.sin(a) * sp);
      d.max = d.life = (boom ? 2.6 : 2.0) + Math.random() * 1.8;
      d.s0 = size * (0.5 + Math.random() * 0.5);
      d.s1 = d.s0 * (2.6 + Math.random() * 1.6);
      d.a = boom ? 0.75 : 0.55;
      if (++made >= n) break;
    }
  }

  private physStep(): void {
    const w = this.world!;
    this.simT += STEP;
    while (this.schedule.length && this.schedule[0].t <= this.simT) {
      const s = this.schedule.shift()!;
      this.boom(s.col, s.order);
    }
    w.step(this.queue!);
    this.queue!.drainContactForceEvents((e) => {
      for (const h of [e.collider1(), e.collider2()]) {
        const p = this.byCollider.get(h);
        if (p && (p.kind === KIND.panel || ((p.kind === KIND.col || p.kind === KIND.tile) && p.floor >= 0 && !p.roof)) && !p.gone && !this.breaking.includes(p)) this.breaking.push(p);
      }
    });
    const crush = this.breaking.splice(0);
    if (this.simT > 0.5) for (const p of crush) (p.kind === KIND.tile ? this.crackPlate(p) : this.breakPiece(p));
    else this.earlyCrush += crush.length;
    this.queue!.drainCollisionEvents((h1, h2, started) => {
      if (!started) return;
      const a = this.byCollider.get(h1);
      const b = this.byCollider.get(h2);
      if (!a || !b) return;
      const nb = a.kind === KIND.nb ? a : b.kind === KIND.nb ? b : null;
      const other = nb === a ? b : a;
      if (!nb || nb.hit || other.kind === KIND.nb || other.kind === KIND.frag || !other.body) return;
      // only a heavy piece slamming into a neighbour counts, not dust and chips
      const v = other.body.linvel();
      if (Math.hypot(v.x, v.y, v.z) * other.body.mass() < 22) return;
      nb.hit = true;
      const t = nb.body!.translation();
      const s = this.toScreen(new THREE.Vector3(t.x, t.y, t.z));
      this.ev.hit(s.x, s.y);
    });
    if (this.firstBoom < 0 && this.lastBoom > 0) this.firstBoom = this.lastBoom;
    // a building cut from the middle out folds in on itself: falling pieces lean inward
    const pull = this.job.tower || this.firstBoom < 0 || this.simT - this.firstBoom > 10 ? 0 : 3.6 * STEP;
    // dust where heavy pieces hit the ground
    let spawned = 0;
    let moving = 0;
    for (const p of this.pieces) {
      if (p.gone || !p.body || p.kind === KIND.nb) continue;
      if (p.body.isSleeping()) continue;
      const v = p.body.linvel();
      const sp2 = v.x * v.x + v.y * v.y + v.z * v.z;
      if (sp2 > 0.12) moving++;
      if (pull && v.y < -1 && p.kind !== KIND.frag) {
        const t = p.body.translation();
        const r = Math.hypot(t.x, t.z);
        if (r > 0.3 && t.y > 0.8) {
          const k = (pull * p.body.mass() * Math.min(1, r / 2)) / r;
          p.body.applyImpulse({ x: -t.x * k, y: 0, z: -t.z * k }, true);
        }
      }
      if (spawned < 3 && p.kind !== KIND.frag && sp2 > 12 && Math.random() < 0.08) {
        const t = p.body.translation();
        if (t.y < 1.6) {
          this.puff(t.x, 0.4, t.z, 5, 1.3);
          spawned++;
        }
      }
    }
    this.frames.push(this.snapshot());
    if (!this.schedule.length) {
      this.calm = moving === 0 ? this.calm + 1 : 0;
      if (this.calm > 50 || this.simT - this.lastBoom > 12) this.settle();
    }
  }

  private snapshot(): Float32Array {
    const a = new Float32Array(this.pieces.length * 7);
    this.pieces.forEach((p, i) => {
      if (p.gone || !p.body) {
        a[i * 7] = NaN;
        return;
      }
      const t = p.body.translation();
      const r = p.body.rotation();
      a.set([t.x, t.y, t.z, r.x, r.y, r.z, r.w], i * 7);
    });
    return a;
  }

  private settle(): void {
    this.phase = "done";
    const L = this.lot;
    let inside = 0;
    let all = 0;
    let hits = 0;
    const m = new THREE.Matrix4();
    const tops: Array<[number, number]> = [];
    for (const p of this.pieces) {
      if (p.kind === KIND.nb) {
        if (p.hit) hits++;
        continue;
      }
      if (p.gone || !p.body || p.kind === KIND.frag) continue;
      const t = p.body.translation();
      const r = p.body.rotation();
      m.makeRotationFromQuaternion(this.q.set(r.x, r.y, r.z, r.w));
      const e = m.elements; // column-major: row y is e[1], e[5], e[9]
      const hy = (Math.abs(e[1]) * p.size.x + Math.abs(e[5]) * p.size.y + Math.abs(e[9]) * p.size.z) / 2;
      if (!p.roof) tops.push([t.y + hy, p.vol]);
      all += p.vol;
      if (t.x >= L.x0 && t.x <= L.x1 && t.z >= L.z0 && t.z <= L.z1) inside += p.vol;
    }
    // how high it still stands: the top of the rubble, leaving out the odd slab or chunk
    // leaning up out of it (the highest few percent of the volume)
    tops.sort((a, b) => b[0] - a[0]);
    let acc = 0;
    let top = 0;
    for (const [y, v] of tops) {
      acc += v;
      top = y;
      if (acc >= all * 0.04) break;
    }
    // the dust of a big collapse rolls out over the lot
    const cx = (L.x0 + L.x1) / 2;
    for (let i = 0; i < 6; i++) this.puff(cx + (Math.random() - 0.5) * 8, 0.8, (Math.random() - 0.5) * 6, 10, 2.2, false, false);
    this.ev.settled({ height: Math.min(1, top / this.height), inLot: all ? inside / all : 0, hits });
  }

  /** Plays the collapse again, slowly, from a low angle. */
  replay(done: () => void): void {
    if (this.phase !== "done" || !this.frames.length) return done();
    this.phase = "replay";
    this.replayT = 0;
    this.replayEv = 0;
    this.replayDone = done;
    for (const d of this.dustData) d.life = 0;
  }

  private applyFrame(a: Float32Array): void {
    const n = a.length / 7;
    this.pieces.forEach((p, i) => {
      if (i >= n || Number.isNaN(a[i * 7])) {
        p.mesh.setMatrixAt(p.idx, this.zero);
        return;
      }
      this.v3.set(a[i * 7], a[i * 7 + 1], a[i * 7 + 2]);
      this.q.set(a[i * 7 + 3], a[i * 7 + 4], a[i * 7 + 5], a[i * 7 + 6]);
      this.m4.compose(this.v3, this.q, p.size);
      p.mesh.setMatrixAt(p.idx, this.m4);
    });
    this.touchMeshes();
  }

  private touchMeshes(): void {
    for (const m of [this.colMesh, this.tileMesh, this.panelMesh, this.fragMesh, this.nbMesh]) m.instanceMatrix.needsUpdate = true;
    for (const o of this.group.children) if (o instanceof THREE.InstancedMesh) o.instanceMatrix.needsUpdate = true;
  }

  /** Copies every body's place to its drawing. */
  private sync(): void {
    for (const p of this.pieces) {
      if (p.gone || !p.body || !this.shown(p)) {
        p.mesh.setMatrixAt(p.idx, this.zero);
        continue;
      }
      const t = p.body.translation();
      const r = p.body.rotation();
      this.v3.set(t.x, t.y, t.z);
      this.q.set(r.x, r.y, r.z, r.w);
      this.m4.compose(this.v3, this.q, p.size);
      p.mesh.setMatrixAt(p.idx, this.m4);
    }
    // neighbours' roofs ride on their top floor
    this.touchMeshes();
  }

  toScreen(v: THREE.Vector3): { x: number; y: number } {
    const p = v.clone().project(this.camera);
    const r = this.canvas.getBoundingClientRect();
    return { x: r.left + ((p.x + 1) / 2) * r.width, y: r.top + ((1 - p.y) / 2) * r.height };
  }

  orbit(dx: number, dy: number): void {
    this.yaw -= dx * 0.008;
    this.pitch = Math.min(1.25, Math.max(0.08, this.pitch + dy * 0.006));
  }

  // ---- the frame -----------------------------------------------------------------------------

  step(dt: number): void {
    this.t += dt;
    if (this.phase === "blast") {
      this.acc += dt * (this.turbo ? 4 : 1);
      const most = this.turbo ? 10 : 3;
      let n = 0;
      while (this.acc >= STEP && n < most && this.phase === "blast") {
        this.physStep();
        this.acc -= STEP;
        n++;
      }
      if (n >= most) this.acc = 0;
      this.sync();
    } else if (this.phase === "replay") {
      const speed = this.turbo ? 1.5 : 0.38;
      const prev = this.replayT;
      this.replayT += dt * speed;
      const f = Math.min(this.frames.length - 1, Math.floor(this.replayT / STEP));
      this.applyFrame(this.frames[f]);
      const pf = Math.floor(prev / STEP);
      while (this.replayEv < this.recs.length && this.recs[this.replayEv].f <= f) {
        const r = this.recs[this.replayEv++];
        if (r.f < pf - 30) continue;
        this.puff(r.x, r.y, r.z, r.n, r.s, r.k === "boom", false);
        if (r.k === "boom") {
          this.flash.position.set(r.x, r.y, r.z);
          this.flashT = 0.3;
          this.shake = Math.min(1, this.shake + 0.4);
        }
      }
      if (f >= this.frames.length - 1) {
        this.phase = "done";
        this.sync();
        const d = this.replayDone;
        this.replayDone = null;
        d?.();
      }
    }
    // dust
    const slow = this.phase === "replay" ? (this.turbo ? 1.5 : 0.38) : 1;
    const g = this.dust.geometry;
    const pos = g.getAttribute("position") as THREE.BufferAttribute;
    const size = g.getAttribute("size") as THREE.BufferAttribute;
    const alpha = g.getAttribute("alpha") as THREE.BufferAttribute;
    this.dustData.forEach((d, i) => {
      if (d.life > 0) {
        const ddt = dt * slow;
        d.life -= ddt;
        d.p.addScaledVector(d.v, ddt);
        d.v.multiplyScalar(Math.pow(0.4, ddt));
        d.v.y += 0.12 * ddt;
        if (d.p.y < 0.3) d.p.y = 0.3;
        const k = 1 - d.life / d.max;
        pos.setXYZ(i, d.p.x, d.p.y, d.p.z);
        size.setX(i, d.s0 + (d.s1 - d.s0) * Math.sqrt(k));
        alpha.setX(i, d.a * Math.min(1, k * 6) * (1 - k));
      } else alpha.setX(i, 0);
    });
    pos.needsUpdate = size.needsUpdate = alpha.needsUpdate = true;
    // flash
    this.flashT = Math.max(0, this.flashT - dt);
    this.flash.intensity = this.flashT > 0 ? 260 * (this.flashT / 0.3) : 0;
    // camera
    if (this.idle) this.yaw += dt * 0.12;
    if (this.phase === "replay") this.yaw += dt * 0.16;
    // after the collapse the camera looks down on the lot from higher up, so the rubble shows
    // above the results card; the replay watches from low down
    if (this.phase === "done" && !this.idle) {
      this.camGoal.set(0, -lotRadius(this) * 0.12, (this.lot.z0 + this.lot.z1) / 2 + 3);
      this.yaw += (0.25 - this.yaw) * Math.min(1, dt * 1.2);
    }
    else if (this.phase === "replay" || this.phase === "blast") this.camGoal.set(0, this.height * (this.phase === "replay" ? 0.32 : 0.42), 0);
    this.camTarget.lerp(this.camGoal, Math.min(1, dt * (this.phase === "done" ? 1.5 : 4)));
    const lotR = lotRadius(this);
    const r = this.phase === "plan" && this.floor >= 0 ? this.camR * 0.62 : this.phase === "done" && !this.idle ? lotR : this.camR;
    const goalPitch = this.phase === "plan" && this.floor >= 0 ? Math.max(this.pitch, 0.85) : this.phase === "replay" ? 0.16 : this.phase === "done" && !this.idle ? 0.95 : this.pitch;
    this.pitchNow += (goalPitch - this.pitchNow) * Math.min(1, dt * (this.phase === "done" ? 1.5 : 5));
    const pitch = this.pitchNow;
    this.shake = Math.max(0, this.shake - dt * 1.6);
    const sh = this.shake * this.shake * 0.5;
    this.camera.position.set(
      this.camTarget.x + Math.sin(this.yaw) * Math.cos(pitch) * r + (Math.random() - 0.5) * sh,
      this.camTarget.y + Math.sin(pitch) * r + (Math.random() - 0.5) * sh,
      this.camTarget.z + Math.cos(this.yaw) * Math.cos(pitch) * r,
    );
    this.camera.lookAt(this.camTarget);
    this.sun.target.position.set(0, 0, 0);
    this.renderer.render(this.scene, this.camera);
  }

  dispose(): void {
    this.ro.disconnect();
    for (const d of this.disposables) d.dispose();
    this.dust.geometry.dispose();
    (this.dust.material as THREE.Material).dispose();
    this.queue?.free();
    this.world?.free();
    this.queue = null;
    this.world = null;
    this.renderer.dispose();
  }
}
