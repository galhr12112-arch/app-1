import { Suspense, useEffect, useMemo, useRef, type RefObject } from 'react';
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';

import type { MaterialSettings, ModelSettings, ProductForm } from '@/features/studio/types';

import { useLoader, useThree } from './fiber';
import { GltfProduct, ModelErrorBoundary } from './GltfProduct';
import { applyMaterialSettings, imageAspect, prepareLabelTexture } from './materials';

export interface ProductModelProps {
  form: ProductForm;
  material: MaterialSettings;
  photoUri: string | null;
  allowTransmission: boolean;
  detail: number;
  groupRef: RefObject<THREE.Group | null>;
  /** Loadable URL of the GLB when form is 'model'. */
  modelUri?: string | null;
  modelSettings?: ModelSettings | null;
  onModelError?: (message: string) => void;
  /** Called once the product shown is final: GLB loaded, or photo texture applied, or plain form. */
  onProductReady?: () => void;
}

/** The body material is shared by every form and updated in place when settings change. */
function useBodyMaterial(settings: MaterialSettings, allowTransmission: boolean) {
  const invalidate = useThree((s) => s.invalidate);
  const material = useMemo(() => new THREE.MeshPhysicalMaterial({ envMapIntensity: 1 }), []);
  useEffect(() => {
    applyMaterialSettings(material, settings, { allowTransmission });
    invalidate();
  }, [material, settings, allowTransmission, invalidate]);
  useEffect(() => () => material.dispose(), [material]);
  return material;
}

function useLabelMaterial(texture: THREE.Texture | null) {
  const material = useMemo(
    () =>
      texture
        ? new THREE.MeshPhysicalMaterial({ map: texture, roughness: 0.42, metalness: 0, clearcoat: 0.35, clearcoatRoughness: 0.2 })
        : null,
    [texture],
  );
  useEffect(() => () => material?.dispose(), [material]);
  return material;
}

/** Geometry for each form, built once per form/detail and disposed on change. */
function useGeometry<T extends THREE.BufferGeometry>(factory: () => T, deps: unknown[]): T {
  // Geometry is rebuilt only when its numeric inputs change.
  const key = deps.join('|');
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const geometry = useMemo(() => factory(), [key]);
  useEffect(() => () => geometry.dispose(), [geometry]);
  return geometry;
}

const BOTTLE_PROFILE: [number, number][] = [
  [0, 0], [0.34, 0], [0.38, 0.02], [0.4, 0.08], [0.4, 1.02], [0.38, 1.14], [0.3, 1.27], [0.19, 1.36], [0.16, 1.42], [0.16, 1.56], [0, 1.56],
];

function Forms({ form, body, label, aspect, detail }: { form: ProductForm; body: THREE.Material; label: THREE.Material | null; aspect: number; detail: number }) {
  const segs = detail;
  const cardGeo = useGeometry(() => {
    const w = aspect >= 1 ? 1.5 : 1.5 * aspect;
    const h = aspect >= 1 ? 1.5 / aspect : 1.5;
    return new THREE.BoxGeometry(w, h, 0.05);
  }, [aspect]);
  const boxGeo = useGeometry(() => new RoundedBoxGeometry(1.1, 1.45, 0.68, 4, 0.06), []);
  const bottleGeo = useGeometry(
    () => new THREE.LatheGeometry(BOTTLE_PROFILE.map(([x, y]) => new THREE.Vector2(x, y)), segs),
    [segs],
  );
  const bottleCapGeo = useGeometry(() => new THREE.CylinderGeometry(0.17, 0.17, 0.2, segs), [segs]);
  const bottleLabel = useMemo(() => {
    const theta = 2.3;
    const h = Math.min(0.82, Math.max(0.3, (0.405 * theta) / aspect));
    return { theta, h };
  }, [aspect]);
  const bottleLabelGeo = useGeometry(
    () => new THREE.CylinderGeometry(0.405, 0.405, bottleLabel.h, segs, 1, true, -bottleLabel.theta / 2, bottleLabel.theta),
    [bottleLabel, segs],
  );
  const canGeo = useGeometry(() => new THREE.CylinderGeometry(0.42, 0.42, 1.3, segs), [segs]);
  const canLabelGeo = useGeometry(() => new THREE.CylinderGeometry(0.424, 0.424, 1.02, segs, 1, true), [segs]);
  const sphereGeo = useGeometry(() => new THREE.SphereGeometry(0.72, segs, Math.round(segs * 0.66)), [segs]);

  switch (form) {
    case 'card': {
      const h = (cardGeo.parameters as { height: number }).height;
      const face = label ?? body;
      return (
        <mesh geometry={cardGeo} material={[body, body, body, body, face, face]} position={[0, h / 2 + 0.03, 0]} castShadow receiveShadow />
      );
    }
    case 'box':
      return (
        <mesh geometry={boxGeo} material={[body, body, body, body, label ?? body, body]} position={[0, 0.725, 0]} castShadow receiveShadow />
      );
    case 'bottle':
      return (
        <group>
          <mesh geometry={bottleGeo} material={body} castShadow receiveShadow />
          <mesh geometry={bottleCapGeo} position={[0, 1.62, 0]} castShadow>
            <meshPhysicalMaterial color="#1A1B22" metalness={0.9} roughness={0.25} />
          </mesh>
          {label ? <mesh geometry={bottleLabelGeo} material={label} position={[0, 0.56, 0]} /> : null}
        </group>
      );
    case 'can':
      return (
        <group position={[0, 0.65, 0]}>
          <mesh geometry={canGeo} material={body} castShadow receiveShadow />
          {label ? <mesh geometry={canLabelGeo} material={label} /> : null}
        </group>
      );
    case 'sphere':
    case 'model':
      return <mesh geometry={sphereGeo} material={body} position={[0, 0.74, 0]} castShadow receiveShadow />;
  }
}

function WithPhoto({ uri, form, body, detail, onReady }: { uri: string; form: ProductForm; body: THREE.Material; detail: number; onReady?: () => void }) {
  const loaded = useLoader(THREE.TextureLoader, uri);
  const aspect = imageAspect(loaded);
  // Cans wrap the label all the way round: tile the photo so it isn't stretched.
  const repeat = form === 'can' ? Math.max(1, Math.round((2 * Math.PI * 0.424) / (1.02 * aspect))) : 1;
  const texture = useMemo(() => prepareLabelTexture(loaded, repeat), [loaded, repeat]);
  const label = useLabelMaterial(texture);
  useEffect(() => {
    onReady?.();
  }, [label, onReady]);
  return <Forms form={form} body={body} label={label} aspect={aspect} detail={detail} />;
}

/** The product on the turntable. Rotation (yaw) is driven by the CameraRig through `groupRef`. */
export function ProductModel({ form, material, photoUri, allowTransmission, detail, groupRef, modelUri, modelSettings, onModelError, onProductReady }: ProductModelProps) {
  const body = useBodyMaterial(material, allowTransmission);
  const plain = <Forms form={form === 'model' ? 'box' : form} body={body} label={null} aspect={0.8} detail={detail} />;
  const plainFinal = form !== 'model' && !photoUri;
  useEffect(() => {
    if (plainFinal) onProductReady?.();
  }, [plainFinal, onProductReady]);
  if (form === 'model') {
    return (
      <group ref={groupRef}>
        {modelUri && modelSettings ? (
          <ModelErrorBoundary resetKey={modelUri} fallback={plain} onError={onModelError}>
            <Suspense fallback={<LoadingPlaceholder />}>
              <GltfProduct uri={modelUri} settings={modelSettings} material={material} allowTransmission={allowTransmission} onReady={onProductReady} />
            </Suspense>
          </ModelErrorBoundary>
        ) : (
          <LoadingPlaceholder />
        )}
      </group>
    );
  }
  return (
    <group ref={groupRef}>
      {photoUri ? (
        <Suspense fallback={plain}>
          <WithPhoto uri={photoUri} form={form} body={body} detail={detail} onReady={onProductReady} />
        </Suspense>
      ) : (
        plain
      )}
    </group>
  );
}

/** Wireframe stand-in while a model downloads / parses. */
function LoadingPlaceholder() {
  return (
    <mesh position={[0, 0.75, 0]}>
      <icosahedronGeometry args={[0.55, 1]} />
      <meshBasicMaterial color="#8B6CFF" wireframe transparent opacity={0.45} />
    </mesh>
  );
}

/** Keeps a stable ref object for the product group. */
export function useProductGroupRef() {
  return useRef<THREE.Group>(null);
}
