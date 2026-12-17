import { Component, useEffect, useMemo, type ReactNode } from 'react';
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';

import type { MaterialSettings, ModelSettings } from '@/features/studio/types';

import { useLoader, useThree } from './fiber';
import { applyMaterialSettings } from './materials';
import { fitModel } from './modelFit';

const DEG = Math.PI / 180;

type MeshWithMaterial = THREE.Mesh<THREE.BufferGeometry, THREE.Material | THREE.Material[]>;

/** Clones the loaded scene, enables shadows and returns the fit transform. */
function prepare(scene: THREE.Object3D) {
  const root = scene.clone(true);
  const meshes: MeshWithMaterial[] = [];
  root.traverse((o) => {
    const m = o as MeshWithMaterial;
    if (m.isMesh) {
      m.castShadow = true;
      m.receiveShadow = true;
      meshes.push(m);
    }
  });
  root.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(root);
  const fit = fitModel({ min: box.min.toArray() as [number, number, number], max: box.max.toArray() as [number, number, number] });
  const originals = new Map(meshes.map((m) => [m, m.material]));
  return { root, meshes, originals, fit };
}

/** Replaces model materials with the studio material, keeping each part's colour texture and normal map. */
function studioMaterialsFor(originals: Map<MeshWithMaterial, THREE.Material | THREE.Material[]>, settings: MaterialSettings, allowTransmission: boolean) {
  const made = new Map<THREE.Material, THREE.MeshPhysicalMaterial>();
  const swap = (src: THREE.Material) => {
    let out = made.get(src);
    if (!out) {
      out = new THREE.MeshPhysicalMaterial();
      applyMaterialSettings(out, settings, { allowTransmission });
      const s = src as THREE.MeshStandardMaterial;
      if (s.map) {
        out.map = s.map;
        out.color.set('#ffffff').lerp(new THREE.Color(settings.color), 0.35); // tint the texture towards the chosen colour
      }
      if (s.normalMap) out.normalMap = s.normalMap;
      made.set(src, out);
    }
    return out;
  };
  const assignment = new Map<MeshWithMaterial, THREE.Material | THREE.Material[]>();
  for (const [mesh, mat] of originals) assignment.set(mesh, Array.isArray(mat) ? mat.map(swap) : swap(mat));
  return { assignment, dispose: () => made.forEach((m) => m.dispose()) };
}

function setMaterials(assignment: Map<MeshWithMaterial, THREE.Material | THREE.Material[]>) {
  for (const [mesh, mat] of assignment) mesh.material = mat;
}

export function GltfProduct({ uri, settings, material, allowTransmission, onReady }: { uri: string; settings: ModelSettings; material: MaterialSettings; allowTransmission: boolean; onReady?: () => void }) {
  const gltf = useLoader(GLTFLoader, uri);
  const invalidate = useThree((s) => s.invalidate);
  const prepared = useMemo(() => prepare(gltf.scene), [gltf]);

  // Material mode: original PBR materials or the studio material (rebuilt when it changes).
  const studio = useMemo(
    () => (settings.materialMode === 'studio' ? studioMaterialsFor(prepared.originals, material, allowTransmission) : null),
    [settings.materialMode, prepared, material, allowTransmission],
  );
  useEffect(() => {
    setMaterials(studio ? studio.assignment : prepared.originals);
    invalidate();
    onReady?.();
    return () => studio?.dispose();
  }, [studio, prepared, invalidate, onReady]);

  const s = prepared.fit.scale * settings.scale;
  return (
    <group rotation={[0, settings.yaw * DEG, 0]} position={[0, settings.lift, 0]}>
      <group scale={s}>
        <primitive object={prepared.root} position={prepared.fit.offset} />
      </group>
    </group>
  );
}

/** If a model fails to load (corrupt file, expired URL), show the fallback and report it instead of breaking the viewport. */
export class ModelErrorBoundary extends Component<{ fallback: ReactNode; onError?: (message: string) => void; children: ReactNode; resetKey: string }, { failedKey: string | null }> {
  state = { failedKey: null as string | null };
  static getDerivedStateFromError() {
    return { failedKey: '__pending__' };
  }
  componentDidCatch(error: unknown) {
    this.setState({ failedKey: this.props.resetKey });
    this.props.onError?.(error instanceof Error ? error.message : 'The 3D model could not be loaded.');
  }
  render() {
    const failed = this.state.failedKey !== null && (this.state.failedKey === '__pending__' || this.state.failedKey === this.props.resetKey);
    return failed ? this.props.fallback : this.props.children;
  }
}
