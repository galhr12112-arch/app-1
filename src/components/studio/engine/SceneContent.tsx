import { useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';

import type { GpuCapabilities, StudioEngine } from '@/features/studio/engine';
import type { SceneDocument } from '@/features/studio/types';

import { DepthOfField } from './DepthOfField';
import { useFrame, useThree } from './fiber';
import { ProductModel } from './ProductModel';
import type { QualityProfile } from './quality';

const DEG = Math.PI / 180;

/** Spherical → cartesian for light placement around the product. */
function lightPosition(azimuthDeg: number, elevationDeg: number, radius: number): [number, number, number] {
  const az = azimuthDeg * DEG;
  const el = elevationDeg * DEG;
  return [radius * Math.cos(el) * Math.sin(az), radius * Math.sin(el), radius * Math.cos(el) * Math.cos(az)];
}

/**
 * Drives the on-demand render loop: timeline playback, camera smoothing, auto-rotation.
 * Requests another frame only while something is moving, so an idle studio costs ~0 GPU.
 */
function CameraRig({ engine, doc, productRef }: { engine: StudioEngine; doc: SceneDocument; productRef: React.RefObject<THREE.Group | null> }) {
  const invalidate = useThree((s) => s.invalidate);
  useEffect(() => {
    engine.attach(invalidate);
    return () => engine.detach();
  }, [engine, invalidate]);

  const anim = doc.animation;
  useFrame((state, delta) => {
    const again = engine.step(delta, anim);
    engine.camera.apply(state.camera as THREE.PerspectiveCamera);
    if (productRef.current) productRef.current.rotation.y = engine.productYaw * DEG;
    if (again) invalidate();
  });
  return null;
}

/** HDR-like image based lighting from a procedural studio room (no network download). */
function EnvironmentLighting({ enabled, intensity, supported }: { enabled: boolean; intensity: number; supported: boolean }) {
  const gl = useThree((s) => s.gl);
  const scene = useThree((s) => s.scene);
  const invalidate = useThree((s) => s.invalidate);
  const envMap = useMemo(() => {
    if (!supported) return null;
    try {
      const pmrem = new THREE.PMREMGenerator(gl);
      const room = new RoomEnvironment();
      const target = pmrem.fromScene(room, 0.04);
      room.dispose();
      pmrem.dispose();
      return target;
    } catch (e) {
      console.warn('Environment lighting unavailable', e);
      return null;
    }
  }, [gl, supported]);
  useEffect(() => () => envMap?.dispose(), [envMap]);
  useEffect(() => {
    applyEnvironment(scene, enabled && envMap ? envMap.texture : null, intensity);
    invalidate();
  }, [scene, envMap, enabled, intensity, invalidate]);
  return null;
}

function applyEnvironment(scene: THREE.Scene, texture: THREE.Texture | null, intensity: number) {
  scene.environment = texture;
  scene.environmentIntensity = intensity;
}

function Exposure({ value }: { value: number }) {
  const gl = useThree((s) => s.gl);
  const invalidate = useThree((s) => s.invalidate);
  useEffect(() => {
    setExposure(gl, value);
    invalidate();
  }, [gl, value, invalidate]);
  return null;
}

function setExposure(gl: THREE.WebGLRenderer, value: number) {
  gl.toneMappingExposure = value;
}

function Lights({ doc, shadowMapSize, envActive }: { doc: SceneDocument; shadowMapSize: number; envActive: boolean }) {
  const l = doc.lighting;
  const key = useRef<THREE.DirectionalLight>(null);
  const keyPos = lightPosition(l.keyAzimuth, l.keyElevation, 7);
  const fillPos = lightPosition(l.keyAzimuth - 120, 20, 7);
  const rimPos = lightPosition(l.keyAzimuth + 170, 35, 7);
  return (
    <>
      <hemisphereLight args={['#ffffff', '#1a1a22', envActive ? 0.25 : 0.85]} />
      <directionalLight
        ref={key}
        position={keyPos}
        intensity={l.keyIntensity}
        color={l.keyColor}
        castShadow={l.shadows}
        shadow-mapSize-width={shadowMapSize}
        shadow-mapSize-height={shadowMapSize}
        shadow-camera-left={-4.5}
        shadow-camera-right={4.5}
        shadow-camera-top={4.5}
        shadow-camera-bottom={-4.5}
        shadow-camera-near={0.5}
        shadow-camera-far={20}
        shadow-bias={-0.0004}
        shadow-normalBias={0.02}
      />
      <directionalLight position={fillPos} intensity={l.fillIntensity} color="#ffffff" />
      <directionalLight position={rimPos} intensity={l.rimIntensity} color={l.rimColor} />
    </>
  );
}

export interface SceneContentProps {
  engine: StudioEngine;
  doc: SceneDocument;
  photoUri: string | null;
  quality: QualityProfile;
  caps: GpuCapabilities;
  modelUri?: string | null;
  onModelError?: (message: string) => void;
  onProductReady?: () => void;
}

const BACKDROP_VERTEX = `
varying vec3 vDir;
void main() {
  vDir = normalize(position);
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`;
const BACKDROP_FRAGMENT = `
uniform vec3 bottom;
uniform vec3 top;
varying vec3 vDir;
void main() {
  float t = smoothstep(-0.15, 0.75, vDir.y);
  gl_FragColor = vec4(mix(bottom, top, t), 1.0);
  #include <colorspace_fragment>
}`;

/** Solid colour, or a vertical studio gradient on a large inverted sphere (works on WebGL and expo-gl). */
function Backdrop({ bottom, top }: { bottom: string; top: string }) {
  const material = useMemo(
    () =>
      new THREE.ShaderMaterial({
        uniforms: { bottom: { value: new THREE.Color() }, top: { value: new THREE.Color() } },
        vertexShader: BACKDROP_VERTEX,
        fragmentShader: BACKDROP_FRAGMENT,
        side: THREE.BackSide,
        depthWrite: false,
        fog: false,
      }),
    [],
  );
  const invalidate = useThree((s) => s.invalidate);
  useEffect(() => {
    setGradient(material, bottom, top);
    invalidate();
  }, [material, bottom, top, invalidate]);
  useEffect(() => () => material.dispose(), [material]);
  if (bottom.toLowerCase() === top.toLowerCase()) return <color attach="background" args={[bottom]} />;
  return (
    <>
      <color attach="background" args={[bottom]} />
      <mesh material={material} renderOrder={-1} frustumCulled={false}>
        <sphereGeometry args={[40, 32, 16]} />
      </mesh>
    </>
  );
}

function setGradient(m: THREE.ShaderMaterial, bottom: string, top: string) {
  (m.uniforms.bottom.value as THREE.Color).set(bottom);
  (m.uniforms.top.value as THREE.Color).set(top);
}

export function SceneContent({ engine, doc, photoUri, quality, caps, modelUri, onModelError, onProductReady }: SceneContentProps) {
  const productRef = useRef<THREE.Group>(null);
  const l = doc.lighting;
  const envSupported = caps.floatRenderTargets;
  const envActive = envSupported && l.environment;
  return (
    <>
      <Backdrop bottom={l.background} top={l.backgroundTop} />
      <fog attach="fog" args={[l.background, 9, 22]} />
      <Exposure value={l.exposure} />
      <EnvironmentLighting enabled={l.environment} intensity={l.environmentIntensity} supported={envSupported} />
      <Lights doc={doc} shadowMapSize={quality.shadowMapSize} envActive={envActive} />
      <ProductModel
        form={doc.product.form}
        material={doc.material}
        photoUri={doc.product.usePhoto ? photoUri : null}
        allowTransmission={quality.transmission && caps.floatRenderTargets}
        detail={quality.geometryDetail}
        groupRef={productRef}
        modelUri={modelUri}
        modelSettings={doc.product.model}
        onModelError={onModelError}
        onProductReady={onProductReady}
      />
      <mesh rotation={[-Math.PI / 2, 0, 0]} receiveShadow>
        <planeGeometry args={[30, 30]} />
        <shadowMaterial transparent opacity={l.shadows ? l.shadowOpacity : 0} />
      </mesh>
      <CameraRig engine={engine} doc={doc} productRef={productRef} />
      {doc.camera.dof.enabled && caps.floatRenderTargets ? <DepthOfField focus={doc.camera.dof.focus} blur={doc.camera.dof.blur} /> : null}
    </>
  );
}
