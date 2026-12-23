import * as THREE from 'three';
import type { RollResult } from '../types';
import { defaultFaceLabels, faceIndexForValue, rollDiceAriaLabel, rollItems } from './roll-items';
import type { DieShape } from './roll-items';
import { getCustomDiceTexture } from './texture-store';

export interface DiceSceneOptions {
  /** Called after the dice have settled and stayed visible for a few seconds. */
  onFinished?: () => void;
}

export interface MountedDiceScene {
  dispose: () => void;
}

interface RawFace {
  points: THREE.Vector3[];
  normal: THREE.Vector3;
}

interface Piece {
  group: THREE.Group;
  final: THREE.Vector3;
  quat: THREE.Quaternion;
  delay: number;
  duration: number;
  drop: number;
  driftX: number;
  axis: THREE.Vector3;
  turns: number;
}

const UP = new THREE.Vector3(0, 1, 0);
const X_AXIS = new THREE.Vector3(1, 0, 0);
const Y_AXIS = new THREE.Vector3(0, 1, 0);
const Z_AXIS = new THREE.Vector3(0, 0, 1);
const SKIN_COLORS: Record<number, [string, string]> = {
  4: ['#8c2431', '#32131c'],
  6: ['#1d4b74', '#0c1b30'],
  8: ['#1b6450', '#0b2a25'],
  10: ['#5c3b7d', '#1d1538'],
  12: ['#965026', '#381b16'],
  20: ['#7b2225', '#2d0e17'],
  100: ['#55306b', '#150f29'],
};
const rawCache = new Map<DieShape, RawFace[]>();

function orientFace(input: THREE.Vector3[]): RawFace {
  const points = input.map((point) => point.clone());
  const centroid = new THREE.Vector3();
  for (const point of points) centroid.add(point);
  centroid.multiplyScalar(1 / points.length);
  const normal = new THREE.Vector3()
    .subVectors(points[1], points[0])
    .cross(new THREE.Vector3().subVectors(points[2], points[0]))
    .normalize();
  if (normal.dot(centroid) < 0) normal.negate();
  let right = new THREE.Vector3().crossVectors(UP, normal);
  if (right.lengthSq() < 0.000001) right = new THREE.Vector3().crossVectors(normal, Z_AXIS);
  right.normalize();
  const up = new THREE.Vector3().crossVectors(normal, right).normalize();
  points.sort((a, b) => {
    const da = new THREE.Vector3().subVectors(a, centroid);
    const db = new THREE.Vector3().subVectors(b, centroid);
    return Math.atan2(da.dot(up), da.dot(right)) - Math.atan2(db.dot(up), db.dot(right));
  });
  return { points, normal };
}

function sphere(raw: [number, number, number], radius = 0.9): THREE.Vector3 {
  return new THREE.Vector3(...raw).normalize().multiplyScalar(radius);
}

function cubeFaces(): RawFace[] {
  const r = 0.9;
  const vertices: THREE.Vector3[] = [];
  for (const x of [-1, 1]) for (const y of [-1, 1]) for (const z of [-1, 1]) vertices.push(sphere([x, y, z], r));
  return [
    new THREE.Vector3(1, 0, 0),
    new THREE.Vector3(-1, 0, 0),
    new THREE.Vector3(0, 1, 0),
    new THREE.Vector3(0, -1, 0),
    new THREE.Vector3(0, 0, 1),
    new THREE.Vector3(0, 0, -1),
  ].map((normal) => orientFace(vertices.filter((vertex) => vertex.dot(normal) > r * 0.35)));
}

function tetraFaces(): RawFace[] {
  const vertices = [
    sphere([1, 1, 1]),
    sphere([-1, -1, 1]),
    sphere([-1, 1, -1]),
    sphere([1, -1, -1]),
  ];
  const faces: RawFace[] = [];
  for (let a = 0; a < 4; a += 1)
    for (let b = a + 1; b < 4; b += 1)
      for (let c = b + 1; c < 4; c += 1) faces.push(orientFace([vertices[a], vertices[b], vertices[c]]));
  return faces;
}

function octaFaces(): RawFace[] {
  const r = 0.9;
  const faces: RawFace[] = [];
  for (const sx of [1, -1])
    for (const sy of [1, -1])
      for (const sz of [1, -1])
        faces.push(
          orientFace([
            new THREE.Vector3(sx * r, 0, 0),
            new THREE.Vector3(0, sy * r, 0),
            new THREE.Vector3(0, 0, sz * r),
          ]),
        );
  return faces;
}

function icosaVertices(radius = 0.9): THREE.Vector3[] {
  const phi = (1 + Math.sqrt(5)) / 2;
  const raw: Array<[number, number, number]> = [
    [0, 1, phi],
    [0, -1, phi],
    [0, 1, -phi],
    [0, -1, -phi],
    [1, phi, 0],
    [-1, phi, 0],
    [1, -phi, 0],
    [-1, -phi, 0],
    [phi, 0, 1],
    [-phi, 0, 1],
    [phi, 0, -1],
    [-phi, 0, -1],
  ];
  return raw.map((entry) => sphere(entry, radius));
}

function icosaFaces(): RawFace[] {
  const vertices = icosaVertices(0.9);
  let minDistance = Infinity;
  for (let a = 0; a < vertices.length; a += 1)
    for (let b = a + 1; b < vertices.length; b += 1) minDistance = Math.min(minDistance, vertices[a].distanceToSquared(vertices[b]));
  const faces: RawFace[] = [];
  for (let a = 0; a < vertices.length; a += 1)
    for (let b = a + 1; b < vertices.length; b += 1)
      for (let c = b + 1; c < vertices.length; c += 1) {
        const d1 = vertices[a].distanceToSquared(vertices[b]);
        const d2 = vertices[a].distanceToSquared(vertices[c]);
        const d3 = vertices[b].distanceToSquared(vertices[c]);
        const tolerance = minDistance * 0.03;
        if (Math.abs(d1 - minDistance) < tolerance && Math.abs(d2 - minDistance) < tolerance && Math.abs(d3 - minDistance) < tolerance) {
          faces.push(orientFace([vertices[a], vertices[b], vertices[c]]));
        }
      }
  return faces;
}

function dodecaFaces(): RawFace[] {
  const phi = (1 + Math.sqrt(5)) / 2;
  const inv = 1 / phi;
  const raw: Array<[number, number, number]> = [];
  for (const x of [-1, 1]) for (const y of [-1, 1]) for (const z of [-1, 1]) raw.push([x, y, z]);
  for (const a of [-1, 1]) for (const b of [-1, 1]) {
    raw.push([0, a * inv, b * phi]);
    raw.push([a * inv, b * phi, 0]);
    raw.push([a * phi, 0, b * inv]);
  }
  const vertices = raw.map((entry) => sphere(entry, 0.9));
  return icosaVertices(1).map((normal) => {
    const nearest = [...vertices].sort((a, b) => b.dot(normal) - a.dot(normal)).slice(0, 5);
    return orientFace(nearest);
  });
}

function d10Faces(): RawFace[] {
  const top = new THREE.Vector3(0, 0.92, 0);
  const bottom = new THREE.Vector3(0, -0.92, 0);
  const ring: THREE.Vector3[] = [];
  for (let i = 0; i < 5; i += 1) {
    const angle = (i * Math.PI * 2) / 5 - Math.PI / 2;
    ring.push(new THREE.Vector3(Math.cos(angle) * 0.82, 0, Math.sin(angle) * 0.82));
  }
  const faces: RawFace[] = [];
  for (let i = 0; i < 5; i += 1) faces.push(orientFace([top, ring[i], ring[(i + 1) % 5]]));
  for (let i = 0; i < 5; i += 1) faces.push(orientFace([bottom, ring[(i + 1) % 5], ring[i]]));
  return faces;
}

function rawFaces(shape: DieShape): RawFace[] {
  const cached = rawCache.get(shape);
  if (cached) return cached;
  const built =
    shape === 4
      ? tetraFaces()
      : shape === 6
        ? cubeFaces()
        : shape === 8
          ? octaFaces()
          : shape === 10
            ? d10Faces()
            : shape === 12
              ? dodecaFaces()
              : icosaFaces();
  rawCache.set(shape, built);
  return built;
}

function makeSkinCanvas(sides: number): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');
  if (!ctx) return canvas;
  const [inner, outer] = SKIN_COLORS[sides] ?? SKIN_COLORS[6];
  const gradient = ctx.createRadialGradient(112, 104, 8, 128, 128, 180);
  gradient.addColorStop(0, inner);
  gradient.addColorStop(1, outer);
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, 256, 256);
  ctx.strokeStyle = 'rgba(240,200,125,.7)';
  ctx.lineWidth = 4;
  ctx.strokeRect(9, 9, 238, 238);
  return canvas;
}

async function loadSkin(sides: number): Promise<{ image: CanvasImageSource; revoke: () => void }> {
  let blob: Blob | null = await getCustomDiceTexture(sides);
  if (!blob) {
    try {
      const response = await fetch(`/dice-textures/d${sides}.png`);
      if (response.ok) blob = await response.blob();
    } catch {
      blob = null;
    }
  }
  if (blob) {
    const url = URL.createObjectURL(blob);
    const image = new Image();
    try {
      await new Promise<void>((resolve, reject) => {
        image.onload = () => resolve();
        image.onerror = () => reject(new Error('skin load error'));
        image.src = url;
      });
      return { image, revoke: () => URL.revokeObjectURL(url) };
    } catch {
      URL.revokeObjectURL(url);
    }
  }
  return { image: makeSkinCanvas(sides), revoke: () => undefined };
}

function makeFaceTexture(label: string, skin: CanvasImageSource, skinSides: number): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('2D canvas is unavailable for dice textures');
  // Cover-crop any uploaded square or rectangular PNG into the square face texture.
  try {
    const bitmap = skin as CanvasImageSource & { width?: number; height?: number; naturalWidth?: number; naturalHeight?: number };
    const sw = bitmap.width ?? bitmap.naturalWidth ?? size;
    const sh = bitmap.height ?? bitmap.naturalHeight ?? size;
    const crop = Math.min(sw, sh);
    ctx.drawImage(skin, (sw - crop) / 2, (sh - crop) / 2, crop, crop, 0, 0, size, size);
  } catch {
    const fallback = makeSkinCanvas(skinSides);
    ctx.drawImage(fallback, 0, 0);
  }
  // A restrained dark plate makes the rolled value readable on any uploaded skin.
  const plate = ctx.createRadialGradient(128, 124, 12, 128, 128, 97);
  plate.addColorStop(0, 'rgba(8,8,22,.42)');
  plate.addColorStop(0.72, 'rgba(8,8,22,.28)');
  plate.addColorStop(1, 'rgba(8,8,22,0)');
  ctx.fillStyle = plate;
  ctx.fillRect(0, 0, size, size);
  const fontSize = skinSides === 4 ? 90 : label.length >= 3 ? 72 : label.length === 2 ? 100 : 118;
  ctx.font = `700 ${fontSize}px Georgia, "Times New Roman", serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.lineJoin = 'round';
  ctx.shadowColor = 'rgba(0,0,0,.75)';
  ctx.shadowBlur = 7;
  ctx.shadowOffsetY = 3;
  ctx.strokeStyle = '#23142a';
  ctx.lineWidth = 10;
  ctx.strokeText(label, 128, 134);
  ctx.shadowColor = 'transparent';
  ctx.fillStyle = '#fff1d0';
  ctx.fillText(label, 128, 134);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  texture.needsUpdate = true;
  return texture;
}

function faceGeometry(face: RawFace, finalQuat: THREE.Quaternion): THREE.BufferGeometry {
  const center = new THREE.Vector3();
  for (const point of face.points) center.add(point);
  center.multiplyScalar(1 / face.points.length);
  const inverse = finalQuat.clone().invert();
  const right = X_AXIS.clone().applyQuaternion(inverse);
  const up = Y_AXIS.clone().applyQuaternion(inverse);
  const offsets = face.points.map((point) => new THREE.Vector3().subVectors(point, center));
  const radius = Math.max(...offsets.map((offset) => offset.length()), 0.001);
  const positions: number[] = [];
  const uvs: number[] = [];
  for (let i = 0; i < face.points.length; i += 1) {
    positions.push(face.points[i].x, face.points[i].y, face.points[i].z);
    uvs.push(0.5 + offsets[i].dot(right) / (radius * 2), 0.5 + offsets[i].dot(up) / (radius * 2));
  }
  const indices: number[] = [];
  for (let i = 1; i < face.points.length - 1; i += 1) indices.push(0, i, i + 1);
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  return geometry;
}

function groupForLabels(
  shape: DieShape,
  labels: string[],
  skin: CanvasImageSource,
  skinSides: number,
  textures: Map<string, THREE.CanvasTexture>,
  dropped: boolean,
): { group: THREE.Group; faceNormals: THREE.Vector3[] } {
  const group = new THREE.Group();
  const faces = rawFaces(shape);
  const faceNormals: THREE.Vector3[] = [];
  faces.forEach((face, index) => {
    const label = labels[index] ?? '';
    const quat = new THREE.Quaternion().setFromUnitVectors(face.normal, Z_AXIS);
    const key = `${skinSides}:${label}:${index}`;
    let texture = textures.get(key);
    if (!texture) {
      texture = makeFaceTexture(label, skin, skinSides);
      textures.set(key, texture);
    }
    let material = new THREE.MeshStandardMaterial({
      map: texture,
      roughness: 0.48,
      metalness: 0.16,
      transparent: dropped,
      opacity: dropped ? 0.38 : 1,
    });
    if (dropped) material = material.clone();
    const mesh = new THREE.Mesh(faceGeometry(face, quat), material);
    mesh.frustumCulled = false;
    group.add(mesh);
    faceNormals.push(face.normal.clone());
  });
  return { group, faceNormals };
}

/**
 * Lazy Three.js scene. Imported dynamically only while 3D dice are enabled.
 * The canvas lives in the supplied container and is completely removed on dispose.
 */
export async function mountDiceRoll(
  container: HTMLElement,
  roll: RollResult,
  options: DiceSceneOptions = {},
): Promise<MountedDiceScene> {
  const { items } = rollItems(roll);
  if (!items.length) throw new Error('В этом броске нет костей для 3D-отображения');
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.12;
  const canvas = renderer.domElement;
  canvas.className = 'dice3d-canvas';
  canvas.setAttribute('role', 'img');
  canvas.setAttribute('aria-label', rollDiceAriaLabel(roll));
  container.replaceChildren(canvas);
  const scene = new THREE.Scene();
  scene.add(new THREE.AmbientLight(0xfff1d6, 1.65));
  const keyLight = new THREE.DirectionalLight(0xfff3d9, 3.6);
  keyLight.position.set(3, 5, 7);
  scene.add(keyLight);
  const rimLight = new THREE.DirectionalLight(0x88a9ff, 2.1);
  rimLight.position.set(-4, -1.5, 4);
  scene.add(rimLight);
  const backLight = new THREE.DirectionalLight(0xffbd72, 1.7);
  backLight.position.set(1, 3, -6);
  scene.add(backLight);
  const camera = new THREE.PerspectiveCamera(32, 1, 0.1, 100);
  const skinSidesNeeded = [...new Set(items.flatMap((item) => (item.sides === 100 ? [100, 10] : [item.skinSides])))];
  const skins = new Map<number, { image: CanvasImageSource; revoke: () => void }>();
  await Promise.all(
    skinSidesNeeded.map(async (sides) => {
      skins.set(sides, await loadSkin(sides));
    }),
  );
  const textureMap = new Map<string, THREE.CanvasTexture>();
  const pieces: Piece[] = [];
  const logicalCount = items.length;
  const cols = logicalCount === 1 ? 1 : Math.min(6, Math.ceil(Math.sqrt(logicalCount * 1.45)));
  const rows = Math.ceil(logicalCount / cols);
  const spacingX = 2.05;
  const spacingY = 1.9;
  const makePiece = (
    shape: DieShape,
    labels: string[],
    skinSides: number,
    valueIndex: number,
    final: THREE.Vector3,
    dropped: boolean,
    index: number,
  ) => {
    const skin = skins.get(skinSides) ?? skins.get(6) ?? skins.get(10);
    if (!skin) return;
    const { group, faceNormals } = groupForLabels(shape, labels, skin.image, skinSides, textureMap, dropped);
    const normal = faceNormals[valueIndex] ?? faceNormals[0];
    const quat = new THREE.Quaternion().setFromUnitVectors(normal, Z_AXIS);
    // Small camera-facing rotation so the silhouette is not unnaturally axis-aligned.
    quat.multiply(new THREE.Quaternion().setFromAxisAngle(Z_AXIS, ((index * 1.7) % 0.32) - 0.16));
    group.position.copy(final);
    group.quaternion.copy(quat);
    scene.add(group);
    const axis = new THREE.Vector3(Math.sin(index * 2.17 + 1), Math.cos(index * 1.13 + 0.4), Math.sin(index * 0.73 + 2)).normalize();
    pieces.push({
      group,
      final: final.clone(),
      quat,
      delay: (index % 7) * 32,
      duration: 1080 + (index % 5) * 85,
      drop: 2.4 + (index % 4) * 0.38,
      driftX: Math.sin(index * 1.7 + 0.8) * 1.3,
      axis,
      turns: 1.35 + (index % 4) * 0.33,
    });
  };
  items.forEach((item, index) => {
    const col = index % cols;
    const row = Math.floor(index / cols);
    const cx = (col - (cols - 1) / 2) * spacingX;
    const cy = ((rows - 1) / 2 - row) * spacingY;
    if (item.sides === 100) {
      const value = Math.max(1, Math.min(100, Math.trunc(item.value)));
      const tensIndex = value === 100 ? 0 : Math.floor(value / 10);
      const unitsIndex = value === 100 ? 0 : value % 10;
      const tensLabels = ['00', '10', '20', '30', '40', '50', '60', '70', '80', '90'];
      const unitsLabels = ['0', '1', '2', '3', '4', '5', '6', '7', '8', '9'];
      makePiece(10, tensLabels, 100, tensIndex, new THREE.Vector3(cx - 0.52, cy, 0.05), item.dropped, index * 2);
      makePiece(10, unitsLabels, 100, unitsIndex, new THREE.Vector3(cx + 0.52, cy, -0.03), item.dropped, index * 2 + 1);
    } else if (item.tokenLabel) {
      const labels = defaultFaceLabels(item.shape);
      labels[0] = item.tokenLabel;
      makePiece(item.shape, labels, 6, 0, new THREE.Vector3(cx, cy, 0), item.dropped, index);
    } else {
      const labels = defaultFaceLabels(item.shape);
      // Cube faces are ordered by axis, not by value (opposites sum to seven),
      // so select the face carrying the rolled label rather than using value - 1.
      const faceIndex = faceIndexForValue(item.shape, item.value);
      makePiece(item.shape, labels, item.skinSides, faceIndex, new THREE.Vector3(cx, cy, 0), item.dropped, index);
    }
  });
  for (const skin of skins.values()) skin.revoke();
  const halfWidth = (cols * spacingX) / 2 + 1.05 + (items.some((item) => item.sides === 100) ? 0.55 : 0);
  const halfHeight = ((rows - 1) * spacingY) / 2 + 1.05;
  const fitCamera = () => {
    const width = Math.max(1, container.clientWidth);
    const height = Math.max(1, container.clientHeight);
    renderer.setSize(width, height, false);
    camera.aspect = width / height;
    camera.updateProjectionMatrix();
    const halfFov = THREE.MathUtils.degToRad(camera.fov / 2);
    const distanceForHeight = halfHeight / Math.tan(halfFov) + 0.25;
    const distanceForWidth = halfWidth / (Math.tan(halfFov) * camera.aspect) + 0.25;
    camera.position.set(0, 0.08, Math.max(distanceForHeight, distanceForWidth, 3.4));
    camera.lookAt(0, -0.03, 0);
    renderer.render(scene, camera);
  };
  fitCamera();
  window.addEventListener('resize', fitCamera);
  const start = performance.now();
  const maxDuration = Math.max(...pieces.map((piece) => piece.delay + piece.duration));
  let raf = 0;
  let disposed = false;
  const spinner = new THREE.Quaternion();
  const animate = (now: number) => {
    if (disposed) return;
    let running = false;
    for (const piece of pieces) {
      const raw = Math.max(0, Math.min(1, (now - start - piece.delay) / piece.duration));
      if (raw < 1) running = true;
      const eased = 1 - Math.pow(1 - raw, 3.2);
      spinner.setFromAxisAngle(piece.axis, (1 - eased) * piece.turns * Math.PI * 2);
      piece.group.quaternion.copy(piece.quat).multiply(spinner);
      piece.group.position.set(
        piece.final.x + (1 - eased) * piece.driftX,
        piece.final.y + (1 - eased) * piece.drop + Math.sin(raw * Math.PI) * 0.16,
        piece.final.z + (1 - eased) * -0.55,
      );
    }
    renderer.render(scene, camera);
    if (running) raf = window.requestAnimationFrame(animate);
  };
  raf = window.requestAnimationFrame(animate);
  const holdTimer = window.setTimeout(() => {
    if (!disposed) options.onFinished?.();
  }, maxDuration + 3600);
  return {
    dispose: () => {
      if (disposed) return;
      disposed = true;
      window.cancelAnimationFrame(raf);
      window.clearTimeout(holdTimer);
      window.removeEventListener('resize', fitCamera);
      scene.traverse((object) => {
        const mesh = object as THREE.Mesh;
        if (!mesh.isMesh) return;
        mesh.geometry.dispose();
        const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
        for (const material of materials) material.dispose();
      });
      for (const texture of textureMap.values()) texture.dispose();
      renderer.dispose();
      renderer.forceContextLoss();
      if (canvas.parentElement === container) container.removeChild(canvas);
    },
  };
}
