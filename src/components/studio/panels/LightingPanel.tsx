import { View } from 'react-native';

import { BACKGROUND_SWATCHES, LIGHTING_ORDER, LIGHTING_PRESETS } from '@/features/studio/presets';
import { applyLightingPreset } from '@/features/studio/scene';
import type { LightingSettings } from '@/features/studio/types';
import type { StudioDocument } from '@/features/studio/useStudioDocument';
import { spacing } from '@/theme';

import { ChipGroup } from '../controls/Chips';
import { ColorControl } from '../controls/ColorControl';
import { Group, Note, ToggleRow } from '../controls/Row';
import { Slider } from '../controls/Slider';

const LIGHT_COLORS = ['#FFFFFF', '#FFF1DC', '#FFD9A8', '#DDE6FF', '#A8C8FF', '#FFB3C7', '#B8FFE4'];

export function LightingPanel({ studio, environmentSupported }: { studio: StudioDocument; environmentSupported: boolean }) {
  const l = studio.doc.lighting;
  const set = <K extends keyof LightingSettings>(key: K) => ({
    onChange: (v: LightingSettings[K]) => studio.preview((d) => ({ ...d, lighting: { ...d.lighting, [key]: v } })),
    onCommit: (v: LightingSettings[K]) => studio.commit((d) => ({ ...d, lighting: { ...d.lighting, [key]: v } })),
  });
  const toggle = (key: 'environment' | 'shadows') => (v: boolean) => studio.commit((d) => ({ ...d, lighting: { ...d.lighting, [key]: v } }));
  const x = (v: number) => `${v.toFixed(1)}×`;
  const deg = (v: number) => `${Math.round(v)}°`;
  return (
    <View style={{ gap: spacing.lg }}>
      <Group title="STUDIO PRESETS">
        <ChipGroup
          label="Lighting preset"
          testIDPrefix="lighting"
          options={LIGHTING_ORDER.map((k) => ({ key: k, label: LIGHTING_PRESETS[k].label }))}
          value={l.preset}
          onSelect={(k) => studio.commit((d) => applyLightingPreset(d, k))}
        />
      </Group>
      <Group title="KEY LIGHT">
        <Slider label="Intensity" value={l.keyIntensity} min={0} max={6} format={x} {...set('keyIntensity')} testID="slider-key" />
        <Slider label="Angle" value={l.keyAzimuth} min={-180} max={180} step={1} format={deg} {...set('keyAzimuth')} />
        <Slider label="Height" value={l.keyElevation} min={5} max={85} step={1} format={deg} {...set('keyElevation')} />
        <ColorControl label="Key colour" value={l.keyColor} swatches={LIGHT_COLORS} {...set('keyColor')} />
      </Group>
      <Group title="FILL & RIM">
        <Slider label="Fill" value={l.fillIntensity} min={0} max={3} format={x} {...set('fillIntensity')} />
        <Slider label="Rim" value={l.rimIntensity} min={0} max={8} format={x} {...set('rimIntensity')} />
        <ColorControl label="Rim colour" value={l.rimColor} swatches={LIGHT_COLORS} {...set('rimColor')} />
      </Group>
      <Group title="ENVIRONMENT">
        <ToggleRow
          label="Studio reflections (HDR environment)"
          hint={environmentSupported ? 'Image-based lighting for realistic reflections' : 'Not supported by this GPU — direct lights only'}
          value={l.environment && environmentSupported}
          disabled={!environmentSupported}
          onChange={toggle('environment')}
        />
        <Slider label="Reflection strength" value={l.environmentIntensity} min={0} max={2} format={x} disabled={!l.environment || !environmentSupported} {...set('environmentIntensity')} />
        <Slider label="Exposure" value={l.exposure} min={0.3} max={2} format={x} {...set('exposure')} />
      </Group>
      <Group title="SHADOWS & BACKDROP">
        <ToggleRow label="Soft shadows" value={l.shadows} onChange={toggle('shadows')} testID="toggle-shadows" />
        <Slider label="Shadow strength" value={l.shadowOpacity} min={0} max={1} format={(v) => `${Math.round(v * 100)}%`} disabled={!l.shadows} {...set('shadowOpacity')} />
        <ColorControl label="Backdrop (floor)" value={l.background} swatches={BACKGROUND_SWATCHES} {...set('background')} />
        <ColorControl label="Backdrop (top)" value={l.backgroundTop} swatches={BACKGROUND_SWATCHES} {...set('backgroundTop')} />
        <Note>Lights and shadows render on the GPU in real time; shadow resolution follows Render quality in Profile.</Note>
      </Group>
    </View>
  );
}
