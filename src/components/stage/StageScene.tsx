import { useMemo, useRef, type ReactNode } from 'react';
import * as THREE from 'three';

import { colors } from '@/theme';

import { useFrame, useLoader } from './fiber';
import { prepareTexture, type TurntableMotion } from './stageControls';

const MAX_SIZE = 1.55;
const DEPTH = 0.05;

function Turntable({
  motion,
  autoRotate,
  children,
}: {
  motion: TurntableMotion;
  autoRotate: boolean;
  children: ReactNode;
}) {
  const group = useRef<THREE.Group>(null);
  useFrame((_, delta) => {
    group.current?.rotateY(motion.step(delta, autoRotate));
  });
  return <group ref={group}>{children}</group>;
}

/** The product photo mounted on a thin card, sized to the photo's aspect ratio. */
function ProductCard({ uri }: { uri: string }) {
  const texture = useLoader(THREE.TextureLoader, uri);
  const { width, height, materials } = useMemo(() => {
    const map = prepareTexture(texture, THREE.SRGBColorSpace);
    const img = map.image as { width?: number; height?: number } | undefined;
    const aspect = img?.width && img?.height ? img.width / img.height : 1;
    const w = aspect >= 1 ? MAX_SIZE : MAX_SIZE * aspect;
    const h = aspect >= 1 ? MAX_SIZE / aspect : MAX_SIZE;
    const edge = new THREE.MeshStandardMaterial({ color: '#2A2D42', metalness: 0.7, roughness: 0.3 });
    // Unlit so the photo keeps its true colours regardless of the stage lighting.
    const photo = new THREE.MeshBasicMaterial({ map, toneMapped: false });
    // Box face order: +x, -x, +y, -y, +z (front), -z (back). Both faces show the photo.
    return { width: w, height: h, materials: [edge, edge, edge, edge, photo, photo] };
  }, [texture]);

  return (
    <mesh position={[0, height / 2 + 0.08, 0]} material={materials}>
      <boxGeometry args={[width, height, DEPTH]} />
    </mesh>
  );
}

/** Shown before a photo is uploaded: an abstract wireframe form. */
export function PlaceholderForm() {
  const ref = useRef<THREE.Mesh>(null);
  useFrame((_, d) => {
    ref.current?.rotateX(d * 0.25);
  });
  return (
    <group position={[0, 0.95, 0]}>
      <mesh ref={ref}>
        <icosahedronGeometry args={[0.72, 1]} />
        <meshStandardMaterial color={colors.accent} wireframe emissive={colors.accent} emissiveIntensity={0.6} />
      </mesh>
      <mesh>
        <icosahedronGeometry args={[0.38, 0]} />
        <meshStandardMaterial color={colors.cyan} emissive={colors.cyan} emissiveIntensity={0.35} metalness={0.5} roughness={0.3} />
      </mesh>
    </group>
  );
}

function Pedestal() {
  return (
    <group>
      <mesh position={[0, 0.02, 0]}>
        <cylinderGeometry args={[1.25, 1.32, 0.08, 72]} />
        <meshStandardMaterial color="#12131F" metalness={0.7} roughness={0.3} />
      </mesh>
      <mesh position={[0, 0.065, 0]} rotation={[-Math.PI / 2, 0, 0]}>
        <torusGeometry args={[1.22, 0.012, 12, 96]} />
        <meshBasicMaterial color={colors.cyan} />
      </mesh>
      <mesh position={[0, -0.01, 0]} rotation={[-Math.PI / 2, 0, 0]}>
        <circleGeometry args={[2.6, 64]} />
        <meshBasicMaterial color={colors.accent} transparent opacity={0.06} />
      </mesh>
    </group>
  );
}

export function StageScene({
  uri,
  motion,
  autoRotate,
  content,
}: {
  uri: string | null;
  motion: TurntableMotion;
  autoRotate: boolean;
  content?: ReactNode;
}) {
  return (
    <>
      <color attach="background" args={['#0A0A12']} />
      <fog attach="fog" args={['#0A0A12', 6, 12]} />
      <ambientLight intensity={0.55} />
      <directionalLight position={[3, 5, 4]} intensity={1.6} />
      <pointLight position={[-3, 2, -2]} intensity={8} color={colors.cyan} distance={10} />
      <pointLight position={[3, 1, -3]} intensity={6} color={colors.accent} distance={10} />
      <Turntable motion={motion} autoRotate={autoRotate}>
        {uri ? <ProductCard uri={uri} /> : (content ?? <PlaceholderForm />)}
        <Pedestal />
      </Turntable>
    </>
  );
}
