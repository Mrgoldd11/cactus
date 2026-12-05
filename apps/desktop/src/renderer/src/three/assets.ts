/**
 * Loading model files from the game folder: `.mesh` → three.js geometry, `.dds` → texture, `.skeleton` → bones
 * and clips. Parsing is in the core (`parseOgreMesh`, `decodeDds`, `parseOgreSkeleton`); here only the cache and
 * conversion to three.js objects.
 */
import * as THREE from 'three';
import { decodeDds, parseOgreMesh, parseOgreSkeleton, skinSlots, SKIN_SLOTS, triangleIndices, type OgreMesh, type OgreSkeleton } from '@kenshi-editor/core';
import type { GameInstallInfo } from '../../../shared/api.ts';

/** Largest texture side in the window: more is not visible on a small model, and decoding takes longer. */
const TEXTURE_MAX = 1024;

const meshes = new Map<string, Promise<OgreMesh | null>>();
const textures = new Map<string, Promise<THREE.Texture | null>>();
const skeletons = new Map<string, Promise<OgreSkeleton | null>>();

function key(game: GameInstallInfo, path: string): string {
  return `${game.kenshi}|${path.toLowerCase()}`;
}

function textureKey(game: GameInstallInfo, path: string, normal: boolean): string {
  return `${key(game, path)}|${normal ? 'normal' : 'color'}`;
}

/** Drop a cached file (it was just copied or replaced on disk): the next load reads it again. */
export function forgetAsset(game: GameInstallInfo, path: string): void {
  const k = key(game, path);
  meshes.delete(k);
  skeletons.delete(k);
  textures.delete(textureKey(game, path, false));
  textures.delete(textureKey(game, path, true));
}

/** Model from the game folder; null — no file. Parse error — exception. */
export function loadMesh(game: GameInstallInfo, path: string): Promise<OgreMesh | null> {
  const k = key(game, path);
  let p = meshes.get(k);
  if (!p) {
    p = window.kedit.readGameAsset(game, path).then((bytes) => (bytes ? parseOgreMesh(bytes) : null));
    p.catch(() => meshes.delete(k));
    meshes.set(k, p);
  }
  return p;
}

/** Skeleton from the game folder (found by file name if not at the path, as Ogre does); null — no file. Parse error — exception. */
export function loadSkeleton(game: GameInstallInfo, path: string): Promise<OgreSkeleton | null> {
  const k = key(game, path);
  let p = skeletons.get(k);
  if (!p) {
    p = window.kedit.readGameAsset(game, path).then((bytes) => (bytes ? parseOgreSkeleton(bytes) : null));
    p.catch(() => skeletons.delete(k));
    skeletons.set(k, p);
  }
  return p;
}

/**
 * Kenshi normal maps store X in alpha and Y in green; three.js expects a standard RGB tangent
 * normal. Build that texture and keep it linear (normal maps must not be sRGB-decoded).
 */
function normalFrom(img: { width: number; height: number; rgba: Uint8Array }): Uint8Array {
  const out = new Uint8Array(img.width * img.height * 4);
  for (let i = 0; i < img.width * img.height; i++) {
    const x = (img.rgba[i * 4 + 3]! / 255) * 2 - 1;
    const y = (img.rgba[i * 4 + 1]! / 255) * 2 - 1;
    const z = Math.sqrt(Math.max(0, 1 - x * x - y * y));
    out[i * 4] = Math.round((x + 1) * 127.5);
    out[i * 4 + 1] = Math.round((y + 1) * 127.5);
    out[i * 4 + 2] = Math.round((z + 1) * 127.5);
    out[i * 4 + 3] = 255;
  }
  return out;
}

/** DDS bytes → three.js texture; null — the format cannot be read. */
function textureFrom(bytes: Uint8Array, normal = false): THREE.Texture | null {
  try {
    const img = decodeDds(bytes, { maxSize: TEXTURE_MAX });
    const data = normal ? normalFrom(img) : img.rgba;
    const tex = new THREE.DataTexture(data, img.width, img.height, THREE.RGBAFormat);
    // DDS stores rows top to bottom, and Ogre UVs count v from the top — no flip needed.
    tex.flipY = false;
    tex.colorSpace = normal ? THREE.NoColorSpace : THREE.SRGBColorSpace;
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.magFilter = THREE.LinearFilter;
    tex.minFilter = THREE.LinearMipmapLinearFilter;
    tex.generateMipmaps = true;
    tex.anisotropy = 4;
    tex.needsUpdate = true;
    return tex;
  } catch {
    return null;
  }
}

/** Texture from the game folder; null — no file or the format cannot be read. */
export function loadTexture(game: GameInstallInfo, path: string, normal = false): Promise<THREE.Texture | null> {
  const k = textureKey(game, path, normal);
  let p = textures.get(k);
  if (!p) {
    p = window.kedit.readGameAsset(game, path).then((bytes) => (bytes ? textureFrom(bytes, normal) : null));
    textures.set(k, p);
  }
  return p;
}

/**
 * Files picked on disk but not yet in the game folder (a wizard preview): put into the caches under
 * `<dir>/<name>` so `buildModel` can show them like game files. Kinds by extension; a file that does
 * not parse loads as missing.
 */
export function primeAssets(game: GameInstallInfo, dir: string, files: readonly { name: string; bytes: Uint8Array }[]): void {
  const safe = <T>(f: () => T): T | null => {
    try {
      return f();
    } catch {
      return null;
    }
  };
  for (const f of files) {
    const k = key(game, `${dir}/${f.name}`);
    if (/\.mesh$/i.test(f.name)) meshes.set(k, Promise.resolve(safe(() => parseOgreMesh(f.bytes))));
    else if (/\.skeleton$/i.test(f.name)) skeletons.set(k, Promise.resolve(safe(() => parseOgreSkeleton(f.bytes))));
    else textures.set(textureKey(game, `${dir}/${f.name}`, false), Promise.resolve(textureFrom(f.bytes)));
  }
}

/**
 * Submesh geometries (one per submesh, the record sets the material). With a skeleton, weighted geometries get
 * `skinIndex`/`skinWeight` for a three.js skeleton of the core bones plus a still bone (see `skinSlots`) and
 * `userData.skinned`.
 */
export function meshGeometries(mesh: OgreMesh, skeleton?: OgreSkeleton): THREE.BufferGeometry[] {
  const out: THREE.BufferGeometry[] = [];
  for (const sub of mesh.submeshes) {
    const idx = triangleIndices(sub);
    if (idx.length === 0) continue;
    const g = sub.geometry;
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(g.positions, 3));
    if (g.uvs) geo.setAttribute('uv', new THREE.BufferAttribute(g.uvs, 2));
    if (g.colors) geo.setAttribute('color', new THREE.BufferAttribute(g.colors, 4));
    geo.setIndex(new THREE.BufferAttribute(idx, 1));
    if (g.normals) geo.setAttribute('normal', new THREE.BufferAttribute(g.normals, 3));
    else geo.computeVertexNormals();
    if (skeleton && g.skin) {
      const slots = skinSlots(g, skeleton);
      geo.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(slots.index, SKIN_SLOTS));
      geo.setAttribute('skinWeight', new THREE.Float32BufferAttribute(slots.weight, SKIN_SLOTS));
      geo.userData['skinned'] = true;
    }
    geo.computeBoundingBox();
    out.push(geo);
  }
  return out;
}
