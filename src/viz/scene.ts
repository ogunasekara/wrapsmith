import {
  ACESFilmicToneMapping, AmbientLight, BackSide, BoxGeometry, BufferGeometry, Color, CylinderGeometry, DirectionalLight, DoubleSide,
  Float32BufferAttribute, FrontSide, Group, HemisphereLight, LineBasicMaterial, LineLoop, Matrix4, Mesh,
  MeshStandardMaterial, PCFShadowMap, PerspectiveCamera, PlaneGeometry, Scene, ShapeUtils, SphereGeometry,
  SRGBColorSpace, TorusGeometry, Vector2, Vector3, WebGLRenderer, type Material, type Texture,
} from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { centroid, type Poly } from '../geometry/poly';
import { assemblyMatrix, panelMatrices, stateAt, stepStates, type StepState } from '../fold/kinematics';
import type { ViewPreset } from '../fold/types';
import { toPlan } from '../styles/common';
import type { WrapOptions, WrapPlan } from '../styles/types';
import { boxTextures, innerTexture, matTexture, paperTexture, type PaperLook } from './textures';

const EPS0 = 0.06; // base gap between paper and gift (cm)
const EPS = 0.07; // gap per layer (cm)
const TILE = 14; // pattern repeat in cm
const HIGHLIGHT = new Color('#d9a93f');

interface PanelView {
  id: string;
  /** Ids of this panel and its ancestors, nearest first. */
  chain: string[];
  /** Layer offset along the panel's normal once it is folded. */
  offset: number;
  bead?: Mesh;
  group: Group;
  outline: LineBasicMaterial;
  front: MeshStandardMaterial;
  back: MeshStandardMaterial;
}

interface TapeView { mesh: Mesh; step: number; kind: 'regular' | 'double'; mat: MeshStandardMaterial }

export interface SceneSettings { look: PaperLook; options: WrapOptions }

export class WrapScene {
  readonly renderer: WebGLRenderer;
  readonly camera = new PerspectiveCamera(35, 1, 1, 5000);
  private scene = new Scene();
  private controls: OrbitControls;
  private root = new Group();
  private assembly = new Group();
  private world = new Group();
  private panels: PanelView[] = [];
  private tapes: TapeView[] = [];
  private decos = new Map<string, Group>();
  private plan: WrapPlan | null = null;
  private states: StepState[] = [];
  private box: Mesh | null = null;
  private textures: { inner: Texture; box: ReturnType<typeof boxTextures>; mat: Texture };
  private patternCache = new Map<PaperLook, Texture>();
  private camTween: { from: Vector3; to: Vector3; tFrom: Vector3; tTo: Vector3; t: number } | null = null;
  private current = { step: 0, t: 1 };
  private reducedMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;
  private lastView: ViewPreset | null = null;
  private resizeObserver: ResizeObserver;
  onFrame: ((dt: number) => void) | null = null;

  constructor(private host: HTMLElement) {
    this.renderer = new WebGLRenderer({ antialias: true, alpha: false });
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
    this.renderer.outputColorSpace = SRGBColorSpace;
    this.renderer.toneMapping = ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.05;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = PCFShadowMap;
    host.appendChild(this.renderer.domElement);
    this.renderer.domElement.setAttribute('aria-label', '3D view of the wrapping step. Drag to turn, scroll or pinch to zoom.');
    this.renderer.domElement.setAttribute('role', 'img');

    this.scene.background = new Color('#16161d');
    this.textures = { inner: innerTexture(), box: boxTextures(), mat: matTexture() };

    const hemi = new HemisphereLight('#fff8ec', '#2a2a35', 1.1);
    this.scene.add(hemi, new AmbientLight('#ffffff', 0.25));
    const sun = new DirectionalLight('#ffffff', 2.0);
    sun.position.set(60, 140, 90);
    sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    sun.shadow.bias = -0.0004;
    sun.shadow.normalBias = 0.02;
    this.scene.add(sun);
    this.sun = sun;

    // Cutting mat floor.
    const matGeo = new PlaneGeometry(1000, 1000);
    matGeo.rotateX(-Math.PI / 2);
    this.textures.mat.repeat.set(100, 100);
    const floor = new Mesh(matGeo, new MeshStandardMaterial({ map: this.textures.mat, roughness: 0.9 }));
    this.floor = floor;
    floor.position.y = -0.4;
    floor.receiveShadow = true;
    this.scene.add(floor);

    this.root.add(this.assembly);
    this.scene.add(this.root, this.world);

    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.enableDamping = true;
    this.controls.maxPolarAngle = Math.PI * 0.49;
    this.controls.addEventListener('start', () => { this.camTween = null; });

    this.resizeObserver = new ResizeObserver(() => this.resize());
    this.resizeObserver.observe(host);
    this.resize();

    let last = performance.now();
    const loop = (now: number) => {
      const dt = Math.min(0.1, (now - last) / 1000);
      last = now;
      this.onFrame?.(dt);
      this.tickCamera(dt);
      this.controls.update();
      this.renderer.render(this.scene, this.camera);
      requestAnimationFrame(loop);
    };
    requestAnimationFrame(loop);
  }

  private sun: DirectionalLight;
  private floor: Mesh;

  /** Background and cutting mat, so the stage follows the page theme. */
  setTheme(background: string, dark: boolean) {
    if (background) (this.scene.background as Color).set(background);
    const mat = matTexture(dark);
    mat.repeat.set(100, 100);
    const material = this.floor.material as MeshStandardMaterial;
    material.map = mat;
    material.needsUpdate = true;
    this.textures.mat.dispose();
    this.textures.mat = mat;
  }

  private resize() {
    const w = this.host.clientWidth || 1, h = this.host.clientHeight || 1;
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }

  private pattern(look: PaperLook) {
    let t = this.patternCache.get(look);
    if (!t) { t = paperTexture(look); this.patternCache.set(look, t); }
    return t;
  }

  /** Rebuild everything for a new plan. Keeps the camera unless the gift changed size a lot. */
  setPlan(plan: WrapPlan, settings: SceneSettings) {
    this.clear();
    this.plan = plan;
    this.states = stepStates(plan.model);
    const { sx, sy, sz } = plan.object;
    const look: PaperLook = settings.options.directional ? 'pines' : settings.look;
    const pattern = this.pattern(look);
    const isCloth = plan.material === 'cloth-or-paper';

    // Which way is "outward" for each panel in the finished wrap?
    const final = this.states[this.states.length - 1];
    const finalMats = panelMatrices(plan.model, final.angles);
    const centre = new Vector3(0, sy / 2, 0);

    let r = 0;
    for (const p of plan.sheet) r = Math.max(r, Math.hypot(p[0], p[1]));

    const up = settings.options.patternUp;
    const uvOf = (x: number, z: number): [number, number] => {
      const [pu, pv] = toPlan(plan.planFrame, [x, z]);
      return up === 'along' ? [pu / TILE, -pv / TILE] : [pv / TILE, pu / TILE];
    };

    for (const panel of plan.model.panels) {
      const fm = finalMats.get(panel.id)!;
      const c = centroid(panel.poly);
      const cw = new Vector3(c[0], 0, c[1]).applyMatrix4(fm);
      const nw = new Vector3(0, 1, 0).transformDirection(fm);
      // +Y is the plain side. If it faces the gift, outward is −Y.
      const outward = nw.dot(cw.clone().sub(centre)) < 0 ? -1 : 1;
      const offset = outward * (EPS0 + panel.layer * EPS);

      // Geometry sits on the panel's own plane; the layer offset is applied
      // in show() and only grows as the panel folds, so a flat sheet lies flat.
      const geo = polyGeometry(panel.poly, 0, uvOf);
      const front = new MeshStandardMaterial({ map: this.textures.inner, side: FrontSide, roughness: 0.85, color: isCloth ? '#efe9dc' : '#ffffff' });
      const back = new MeshStandardMaterial({ map: pattern, side: BackSide, roughness: isCloth ? 0.95 : 0.6, metalness: 0 });
      const g = new Group();
      g.matrixAutoUpdate = false;
      const mf = new Mesh(geo, front), mb = new Mesh(geo, back);
      mf.castShadow = mb.castShadow = true;
      const outlineMat = new LineBasicMaterial({ color: '#16161d', transparent: true, opacity: 0.22 });
      const outline = new LineLoop(lineGeometry(panel.poly, outward * 0.01), outlineMat);
      const outline2 = new LineLoop(lineGeometry(panel.poly, -outward * 0.01), outlineMat);
      g.add(mf, mb, outline, outline2);
      let beadMesh: Mesh | undefined;
      if (panel.bead && panel.hinge) {
        const seg = touching(panel.poly, panel.hinge);
        if (seg) {
          const [a, b] = seg;
          const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
          const bead = new Mesh(new CylinderGeometry(0.24, 0.24, len, 12, 1, true), back.clone());
          (bead.material as MeshStandardMaterial).side = DoubleSide;
          bead.position.set((a[0] + b[0]) / 2, 0, (a[1] + b[1]) / 2);
          bead.quaternion.setFromUnitVectors(new Vector3(0, 1, 0), new Vector3(b[0] - a[0], 0, b[1] - a[1]).normalize());
          bead.castShadow = true;
          bead.visible = false;
          g.add(bead);
          beadMesh = bead;
        }
      }
      this.assembly.add(g);
      const chain: string[] = [];
      for (let cur: string | null = panel.id; cur; cur = plan.model.panels.find((q) => q.id === cur)?.parent ?? null) chain.push(cur);
      this.panels.push({ id: panel.id, chain, offset, group: g, outline: outlineMat, front, back, bead: beadMesh });

      for (const tape of plan.model.tapes.filter((t) => t.panel === panel.id)) {
        // Regular tape sits on the outside; double-sided on the plain inside.
        const side = tape.kind === 'regular' ? outward : -outward;
        // Stay within half a layer gap so the tape never pokes through the next sheet.
        const tOff = side * EPS * 0.4;
        const tGeo = polyGeometry(tape.poly, tOff, uvOf);
        const mat = new MeshStandardMaterial({
          color: tape.kind === 'regular' ? '#cfe9f5' : '#d9a93f',
          transparent: true,
          opacity: tape.kind === 'regular' ? 0.7 : 0.95,
          roughness: 0.2,
          side: DoubleSide,
          emissive: new Color(tape.kind === 'regular' ? '#3b8fb5' : '#a06d00'),
          emissiveIntensity: 0.25,
        });
        const m = new Mesh(tGeo, mat);
        m.renderOrder = 2;
        g.add(m);
        this.tapes.push({ mesh: m, step: tape.step, kind: tape.kind, mat });
      }
    }

    // The gift.
    const bt = this.textures.box;
    const sideMat = new MeshStandardMaterial({ map: bt.side, roughness: 0.9 });
    const topMat = new MeshStandardMaterial({ map: bt.top, roughness: 0.9 });
    // BoxGeometry material order: +x, −x, +y, −y, +z, −z.
    const upsideDown = plan.object.startsUpsideDown;
    const mats: Material[] = [sideMat, sideMat, upsideDown ? sideMat : topMat, upsideDown ? topMat : sideMat, sideMat, sideMat];
    const box = new Mesh(new BoxGeometry(sx - 0.02, sy - 0.02, sz - 0.02), mats);
    box.position.y = sy / 2;
    box.castShadow = box.receiveShadow = true;
    this.assembly.add(box);
    this.box = box;

    // Decorations live in world space around the finished gift.
    if (plan.decorations.ribbon) this.addDeco(plan.decorations.ribbon.revealStep, ribbon(sx, sy, sz));
    if (plan.decorations.knot) this.addDeco(plan.decorations.knot.revealStep, knot(sx, sy, sz, pattern));

    // Shadow camera covers the sheet.
    const s = this.sun.shadow.camera;
    s.left = s.bottom = -r * 1.2; s.right = s.top = r * 1.2; s.near = 1; s.far = 600;
    s.updateProjectionMatrix();
  }

  private addDeco(name: string, g: Group) {
    g.visible = false;
    this.world.add(g);
    this.decos.set(name, g);
  }

  private clear() {
    for (const p of this.panels) {
      p.group.traverse((o) => {
        if ((o as Mesh).geometry) (o as Mesh).geometry.dispose();
      });
      p.front.dispose(); p.back.dispose(); p.outline.dispose();
    }
    for (const t of this.tapes) t.mat.dispose();
    this.assembly.clear();
    this.world.clear();
    this.panels = [];
    this.tapes = [];
    this.decos.clear();
    this.box = null;
  }

  get stepCount() { return this.plan?.model.steps.length ?? 0; }

  /** Show step `step` (1-based; 0 = flat sheet) at progress t ∈ [0, 1]. */
  show(step: number, t: number) {
    if (!this.plan) return;
    this.current = { step, t };
    const plan = this.plan;
    const st = stateAt(plan.model, this.states, step, t);
    const mats = panelMatrices(plan.model, st.angles);
    const A = assemblyMatrix(st.assembly, plan.object.sy / 2);
    const tmp = new Matrix4();
    const moving = new Set(step > 0 ? plan.model.steps[step - 1].moves.map((m) => m.panel) : []);
    const glow = step > 0 && t < 1 ? Math.sin(Math.PI * Math.min(1, t * 1.2)) : 0;
    const hidden = new Set<string>();
    plan.model.steps.forEach((s, i) => {
      if (step > i + 1 || (step === i + 1 && t > 0.55)) s.hide?.forEach((id) => hidden.add(id));
    });
    const lift = new Matrix4();
    // How far the whole gift has been flipped (the root panel only leaves the table then).
    const flipped = Math.min(1, Math.abs(st.assembly.rotX) / 90);
    for (const p of this.panels) {
      // Fold progress of this panel's chain: 0 while everything is flat on the
      // table, 1 once any hinge on the way up to the root is at 90° or more.
      let k = p.chain.length === 1 ? flipped : 0;
      for (const id of p.chain) k = Math.max(k, Math.min(1, Math.abs(st.angles.get(id) ?? 0) / 90));
      lift.makeTranslation(0, p.offset * k, 0);
      p.group.matrix.copy(tmp.multiplyMatrices(A, mats.get(p.id)!).multiply(lift));
      p.group.matrixWorldNeedsUpdate = true;
      p.group.visible = !hidden.has(p.id);
      // A fold ridge only exists once the fold is mostly closed.
      if (p.bead) p.bead.visible = Math.abs(st.angles.get(p.id) ?? 0) > 150;
      const active = moving.has(p.id);
      p.outline.color.set(active ? HIGHLIGHT : '#16161d');
      p.outline.opacity = active ? 0.9 : 0.22;
      p.back.emissive.copy(HIGHLIGHT);
      p.back.emissiveIntensity = active ? 0.12 * glow : 0;
      p.front.emissive.copy(HIGHLIGHT);
      p.front.emissiveIntensity = active ? 0.18 * glow : 0;
    }
    if (this.box) {
      const m = new Matrix4().makeTranslation(0, plan.object.sy / 2, 0);
      this.box.matrixAutoUpdate = false;
      this.box.matrix.multiplyMatrices(A, m);
      this.box.matrixWorldNeedsUpdate = true;
    }
    for (const tp of this.tapes) {
      const show = tp.kind === 'double' ? step >= tp.step : step > tp.step || (step === tp.step && t >= 0.9);
      tp.mesh.visible = show;
      const pulse = step === tp.step ? 0.6 + 0.4 * Math.sin(performance.now() / 220) : 0.25;
      tp.mat.emissiveIntensity = pulse;
    }
    // Decorations appear at the step that reveals them.
    const revealAt = new Map<string, number>();
    plan.model.steps.forEach((s, i) => s.reveal?.forEach((r) => revealAt.set(r, i + 1)));
    for (const [name, g] of this.decos) {
      const at = revealAt.get(name) ?? Infinity;
      const k = step > at ? 1 : step === at ? t : 0;
      g.visible = k > 0.001;
      g.scale.setScalar(0.6 + 0.4 * k);
      g.traverse((o) => {
        const m = (o as Mesh).material as MeshStandardMaterial | undefined;
        if (m) { m.transparent = k < 1; m.opacity = k; }
      });
    }
  }

  /** Keeps tape pulsing while idle. */
  refresh() { this.show(this.current.step, this.current.t); }

  /**
   * Radius around the view target that the paper occupies before, during and
   * after a step, so the camera can frame exactly what moves.
   */
  private extent(step: number, target: Vector3): number {
    const plan = this.plan!;
    const { sx, sy, sz } = plan.object;
    let r = Math.hypot(sx, sy, sz) / 2 + 2;
    const samples: [number, number][] = step <= 0 ? [[0, 1]] : [[step, 0], [step, 0.5], [step, 1]];
    const v = new Vector3();
    for (const [st, t] of samples) {
      const s = stateAt(plan.model, this.states, st, t);
      const mats = panelMatrices(plan.model, s.angles);
      const A = assemblyMatrix(s.assembly, sy / 2);
      for (const p of plan.model.panels) {
        const m = A.clone().multiply(mats.get(p.id)!);
        for (const q of p.poly) r = Math.max(r, v.set(q[0], 0, q[1]).applyMatrix4(m).distanceTo(target));
      }
    }
    if (plan.model.steps[step - 1]?.reveal?.length) r = Math.max(r, Math.hypot(sx, sz) / 2 + sy);
    return r;
  }

  setView(view: ViewPreset, instant = false, step = this.current.step) {
    if (!this.plan) return;
    const { sy } = this.plan.object;
    const aspectFix = Math.max(1, 1.3 / this.camera.aspect);
    const dirs: Record<ViewPreset, [number, number, number]> = {
      iso: [0.85, 1.0, 1.45],
      isoBack: [0.85, 1.0, -1.45],
      front: [0, 0.45, 1],
      end: [1.6, 0.75, 0.6],
      side: [1, 0.4, 0],
      top: [0, 1, 0.3],
      flat: [0, 1, 0.3],
      low: [0.9, 0.35, 1.4],
    };
    const target = new Vector3(0, view === 'top' || view === 'flat' ? 0 : sy * 0.45, 0);
    // Fit the bounding sphere: distance = r / sin(fov/2), a little tighter
    // because a sphere overestimates what's actually on screen.
    const r = this.extent(step, target);
    const tight = view === 'top' || view === 'flat' ? 0.95 : 0.82;
    const dist = Math.max(25, (r / Math.sin((this.camera.fov * Math.PI) / 360)) * tight * aspectFix);
    const d = new Vector3(...dirs[view]).normalize().multiplyScalar(dist);
    const to = target.clone().add(d);
    this.lastView = view;
    if (instant || this.reducedMotion) {
      this.camera.position.copy(to);
      this.controls.target.copy(target);
      this.camTween = null;
      return;
    }
    this.camTween = { from: this.camera.position.clone(), to, tFrom: this.controls.target.clone(), tTo: target, t: 0 };
  }

  get view() { return this.lastView; }

  private tickCamera(dt: number) {
    const tw = this.camTween;
    if (!tw) return;
    tw.t = Math.min(1, tw.t + dt / 0.9);
    const e = tw.t < 0.5 ? 2 * tw.t * tw.t : 1 - Math.pow(-2 * tw.t + 2, 2) / 2;
    this.camera.position.lerpVectors(tw.from, tw.to, e);
    this.controls.target.lerpVectors(tw.tFrom, tw.tTo, e);
    if (tw.t >= 1) this.camTween = null;
  }

  dispose() {
    this.resizeObserver.disconnect();
    this.clear();
    this.renderer.dispose();
  }
}

/** Triangulated flat polygon at height y, normals +Y, with UVs from the roll frame. */
function polyGeometry(poly: Poly, y: number, uv: (x: number, z: number) => [number, number]): BufferGeometry {
  const contour = poly.map((p) => new Vector2(p[0], p[1]));
  const tris = ShapeUtils.triangulateShape(contour, []);
  const pos: number[] = [], nor: number[] = [], uvs: number[] = [];
  for (const [a, b, c] of tris) {
    let i0 = a, i1 = b;
    const p0 = poly[a], p1 = poly[b], p2 = poly[c];
    // Want (p1-p0)×(p2-p0) to point +Y: az*bx − ax*bz > 0.
    const ax = p1[0] - p0[0], az = p1[1] - p0[1], bx = p2[0] - p0[0], bz = p2[1] - p0[1];
    if (az * bx - ax * bz < 0) { i0 = b; i1 = a; }
    for (const i of [i0, i1, c]) {
      pos.push(poly[i][0], y, poly[i][1]);
      nor.push(0, 1, 0);
      uvs.push(...uv(poly[i][0], poly[i][1]));
    }
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new Float32BufferAttribute(nor, 3));
  g.setAttribute('uv', new Float32BufferAttribute(uvs, 2));
  return g;
}

function lineGeometry(poly: Poly, y: number): BufferGeometry {
  const g = new BufferGeometry();
  g.setAttribute('position', new Float32BufferAttribute(poly.flatMap((p) => [p[0], y, p[1]]), 3));
  return g;
}

const RIBBON = '#d9a93f';

function ribbon(sx: number, sy: number, sz: number): Group {
  const g = new Group();
  const mat = new MeshStandardMaterial({ color: RIBBON, roughness: 0.35, metalness: 0.05, emissive: new Color('#3a2a05'), emissiveIntensity: 0.3 });
  const o = 0.55, t = 0.12, w = Math.min(2.2, Math.max(1.2, Math.min(sx, sz) * 0.08));
  const add = (gx: number, gy: number, gz: number, x: number, y: number, z: number) => {
    const m = new Mesh(new BoxGeometry(gx, gy, gz), mat);
    m.position.set(x, y, z);
    m.castShadow = true;
    g.add(m);
  };
  add(sx + 2 * o, t, w, 0, sy + o, 0);
  add(t, sy + o, w, sx / 2 + o, (sy + o) / 2, 0);
  add(t, sy + o, w, -sx / 2 - o, (sy + o) / 2, 0);
  add(w, t, sz + 2 * o, 0, sy + o + 0.01, 0);
  add(w, sy + o, t, 0, (sy + o) / 2, sz / 2 + o);
  add(w, sy + o, t, 0, (sy + o) / 2, -sz / 2 - o);
  // Bow: two loops, a knot and two tails.
  const R = Math.min(7, Math.max(2.5, Math.min(sx, sz) * 0.18));
  for (const s of [-1, 1]) {
    const loop = new Mesh(new TorusGeometry(R, 0.35, 10, 40), mat);
    loop.scale.set(1, 0.55, 1);
    loop.rotation.set(0, 0, s * 0.35);
    loop.scale.z = 3;
    loop.position.set(s * R * 0.95, sy + o + R * 0.35, 0);
    loop.castShadow = true;
    g.add(loop);
    const tail = new Mesh(new BoxGeometry(R * 1.3, t, w), mat);
    tail.position.set(s * R * 0.55, sy + o + 0.15, s * R * 0.4);
    tail.rotation.y = s * 0.6;
    g.add(tail);
  }
  const k = new Mesh(new SphereGeometry(R * 0.28, 16, 12), mat);
  k.scale.set(1, 0.8, 1.2);
  k.position.set(0, sy + o + R * 0.2, 0);
  g.add(k);
  return g;
}

/** A square knot with two splayed "ears", in the cloth's own pattern. */
function knot(sx: number, sy: number, sz: number, pattern: Texture): Group {
  const g = new Group();
  const mat = new MeshStandardMaterial({ map: pattern, roughness: 0.95, side: DoubleSide });
  const r = Math.min(4.5, Math.max(1.8, (sx + sz) * 0.065));
  const base = sy + r * 0.55;
  // Gathered cloth flowing into the knot.
  const gather = new Mesh(new SphereGeometry(r * 1.7, 24, 12, 0, Math.PI * 2, 0, Math.PI / 2), mat);
  gather.scale.set(1.1, 0.35, 1.3);
  gather.position.set(0, sy, 0);
  const core = new Mesh(new SphereGeometry(r, 24, 16), mat);
  core.scale.set(1.3, 0.8, 0.95);
  core.position.set(0, base + r * 0.35, 0);
  g.add(gather, core);
  for (const s of [-1, 1]) {
    const ear = new Mesh(new SphereGeometry(r, 20, 14), mat);
    ear.scale.set(0.55, 1.7, 0.32);
    ear.position.set(s * r * 1.15, base + r * 1.45, 0);
    ear.rotation.z = -s * 0.65;
    ear.castShadow = true;
    g.add(ear);
  }
  g.traverse((o) => { (o as Mesh).castShadow = true; });
  return g;
}

/** Portion of the hinge line that the panel actually touches. */
function touching(poly: Poly, hinge: [readonly [number, number], readonly [number, number]]): [[number, number], [number, number]] | null {
  const [h0, h1] = hinge;
  const dx = h1[0] - h0[0], dz = h1[1] - h0[1];
  const L = Math.hypot(dx, dz) || 1;
  let lo = Infinity, hi = -Infinity;
  for (const q of poly) {
    const rx = q[0] - h0[0], rz = q[1] - h0[1];
    if (Math.abs(rx * dz - rz * dx) / L > 1e-3) continue;
    const t = (rx * dx + rz * dz) / (L * L);
    lo = Math.min(lo, t); hi = Math.max(hi, t);
  }
  if (!(hi > lo)) return null;
  return [[h0[0] + dx * lo, h0[1] + dz * lo], [h0[0] + dx * hi, h0[1] + dz * hi]];
}
