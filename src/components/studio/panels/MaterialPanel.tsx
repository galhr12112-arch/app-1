import { View } from 'react-native';

import { MATERIAL_ORDER, MATERIAL_PRESETS, COLOR_SWATCHES } from '@/features/studio/presets';
import { applyMaterialPreset } from '@/features/studio/scene';
import type { MaterialSettings } from '@/features/studio/types';
import type { StudioDocument } from '@/features/studio/useStudioDocument';
import { spacing } from '@/theme';

import { ChipGroup } from '../controls/Chips';
import { ColorControl } from '../controls/ColorControl';
import { Group, Note } from '../controls/Row';
import { Slider } from '../controls/Slider';

export function MaterialPanel({ studio, transmissionSupported }: { studio: StudioDocument; transmissionSupported: boolean }) {
  const m = studio.doc.material;
  const set = <K extends keyof MaterialSettings>(key: K) => ({
    onChange: (v: MaterialSettings[K]) => studio.preview((d) => ({ ...d, material: { ...d.material, [key]: v } })),
    onCommit: (v: MaterialSettings[K]) => studio.commit((d) => ({ ...d, material: { ...d.material, [key]: v } })),
  });
  const pct = (v: number) => `${Math.round(v * 100)}%`;
  return (
    <View style={{ gap: spacing.lg }}>
      <Group title="MATERIAL">
        <ChipGroup
          label="Material"
          testIDPrefix="material"
          options={MATERIAL_ORDER.map((k) => ({ key: k, label: MATERIAL_PRESETS[k].label, swatch: MATERIAL_PRESETS[k].settings.color }))}
          value={m.preset}
          onSelect={(k) => studio.commit((d) => applyMaterialPreset(d, k))}
        />
      </Group>
      <ColorControl label="Colour" value={m.color} swatches={COLOR_SWATCHES} {...set('color')} />
      <Group title="SURFACE">
        <Slider label="Roughness" value={m.roughness} min={0} max={1} format={pct} {...set('roughness')} testID="slider-roughness" />
        <Slider label="Metallic" value={m.metalness} min={0} max={1} format={pct} {...set('metalness')} testID="slider-metalness" />
        <Slider label="Clear coat" value={m.clearcoat} min={0} max={1} format={pct} {...set('clearcoat')} />
        <Slider label="Transmission (glass)" value={m.transmission} min={0} max={1} format={pct} {...set('transmission')} />
        {!transmissionSupported && m.transmission > 0 ? (
          <Note>This device/quality setting shows glass as see-through without refraction. Switch Render quality to Balanced or High for refraction where the GPU supports it.</Note>
        ) : null}
        <Slider label="Sheen (fabric)" value={m.sheen} min={0} max={1} format={pct} {...set('sheen')} />
      </Group>
    </View>
  );
}
