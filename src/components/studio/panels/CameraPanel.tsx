import { useState } from 'react';
import { View } from 'react-native';

import { Button } from '@/components/ui';
import { CAMERA_ANGLE_ORDER, CAMERA_ANGLES, focalLengthMm } from '@/features/studio/presets';
import { VIEW_LIMITS } from '@/features/studio/scene';
import type { CameraAngle } from '@/features/studio/types';
import type { StudioDocument } from '@/features/studio/useStudioDocument';
import { spacing } from '@/theme';

import { ChipGroup } from '../controls/Chips';
import { Group, Note, ToggleRow } from '../controls/Row';
import { Slider } from '../controls/Slider';

export function CameraPanel({ studio, dofSupported, dofReason }: { studio: StudioDocument; dofSupported: boolean; dofReason: string }) {
  const { engine } = studio;
  const [angle, setAngle] = useState<CameraAngle | null>(null);
  const [fov, setFov] = useState(() => engine.camera.view.fov);
  const dof = studio.doc.camera.dof;

  const goTo = (k: CameraAngle) => {
    setAngle(k);
    const view = CAMERA_ANGLES[k].view;
    setFov(view.fov);
    engine.goTo(view);
    studio.markViewChanged();
  };
  const applyFov = (v: number) => {
    setFov(v);
    setAngle(null);
    engine.camera.setFov(v);
    engine.requestFrame();
  };
  const setDof = (patch: Partial<typeof dof>, commit: boolean) => {
    const fn = (d: typeof studio.doc) => ({ ...d, camera: { ...d.camera, dof: { ...d.camera.dof, ...patch } } });
    if (commit) studio.commit(fn);
    else studio.preview(fn);
  };

  return (
    <View style={{ gap: spacing.lg }}>
      <Group title="SHOWCASE ANGLES">
        <ChipGroup
          label="Camera angle"
          testIDPrefix="angle"
          options={CAMERA_ANGLE_ORDER.map((k) => ({ key: k, label: CAMERA_ANGLES[k].label, icon: CAMERA_ANGLES[k].icon }))}
          value={angle}
          onSelect={goTo}
        />
        <Note>Drag the viewport to orbit, pinch (or scroll) to zoom, and drag with two fingers to pan.</Note>
      </Group>
      <Group title="LENS">
        <Slider
          label="Field of view"
          value={fov}
          min={VIEW_LIMITS.fov[0]}
          max={VIEW_LIMITS.fov[1]}
          step={1}
          format={(v) => `${Math.round(v)}° · ${focalLengthMm(v)}mm`}
          onChange={applyFov}
          onCommit={(v) => {
            applyFov(v);
            studio.markViewChanged();
          }}
        />
      </Group>
      <Group title="DEPTH OF FIELD">
        <ToggleRow label="Depth of field" hint={dofSupported ? 'Blurs what is in front of / behind the focus distance' : dofReason} value={dof.enabled} onChange={(v) => setDof({ enabled: v }, true)} testID="toggle-dof" />
        <Slider label="Focus distance" value={dof.focus} min={1} max={10} format={(v) => `${v.toFixed(1)} m`} disabled={!dof.enabled} onChange={(v) => setDof({ focus: v }, false)} onCommit={(v) => setDof({ focus: v }, true)} />
        <Slider label="Blur" value={dof.blur} min={0} max={1} format={(v) => `${Math.round(v * 100)}%`} disabled={!dof.enabled} onChange={(v) => setDof({ blur: v }, false)} onCommit={(v) => setDof({ blur: v }, true)} />
        <Button
          label="Focus on product"
          icon="crosshair"
          variant="secondary"
          size="md"
          disabled={!dof.enabled}
          onPress={() => setDof({ focus: Number(engine.camera.view.distance.toFixed(2)) }, true)}
        />
      </Group>
    </View>
  );
}
