import { Feather } from '@expo/vector-icons';
import { Platform, Pressable, StyleSheet, View } from 'react-native';

import { AppText, Button } from '@/components/ui';
import type { ModelAsset } from '@/features/projects/assets';
import { formatBytes } from '@/lib/format';
import { PRODUCT_FORMS } from '@/features/studio/presets';
import { applyModelAsset } from '@/features/studio/scene';
import type { ModelSettings } from '@/features/studio/types';
import type { StudioDocument } from '@/features/studio/useStudioDocument';
import { colors, radii, spacing } from '@/theme';

import { ChipGroup } from '../controls/Chips';
import { Group, Note, ToggleRow } from '../controls/Row';
import { Slider } from '../controls/Slider';

export interface ProductPanelProps {
  studio: StudioDocument;
  hasPhoto: boolean;
  busy: boolean;
  onPick: (source: 'library' | 'camera') => void;
  models: ModelAsset[];
  modelError: string | null;
  importing: boolean;
  onImport: () => void;
  onGenerate: () => void;
  onRemoveModel: (asset: ModelAsset) => void;
}

export function ProductPanel({ studio, hasPhoto, busy, onPick, models, modelError, importing, onImport, onGenerate, onRemoveModel }: ProductPanelProps) {
  const p = studio.doc.product;
  const m = p.form === 'model' ? p.model : null;
  const setModel = <K extends keyof ModelSettings>(key: K) => ({
    onChange: (v: ModelSettings[K]) => studio.preview((d) => (d.product.model ? { ...d, product: { ...d.product, model: { ...d.product.model, [key]: v } } } : d)),
    onCommit: (v: ModelSettings[K]) => studio.commit((d) => (d.product.model ? { ...d, product: { ...d.product, model: { ...d.product.model, [key]: v } } } : d)),
  });
  const formOptions = models.length > 0 || p.model ? [...PRODUCT_FORMS, { key: 'model' as const, label: '3D model', icon: 'box' as const }] : PRODUCT_FORMS;

  return (
    <View style={{ gap: spacing.lg }}>
      <Group title="AI 3D MODEL">
        <Button testID="studio-generate-3d" label="Generate 3D from photo" icon="cpu" size="md" onPress={onGenerate} />
        <Button testID="studio-import-model" label="Import GLB model" icon="download" size="md" variant="secondary" loading={importing} disabled={importing} onPress={onImport} />
        {models.length > 0 ? (
          <View style={{ gap: spacing.xs }} testID="model-list">
            {models.map((asset) => {
              const active = p.form === 'model' && p.model?.assetId === asset.id;
              return (
                <View key={asset.id} style={[styles.modelRow, active && styles.modelRowActive]}>
                  <Pressable style={styles.modelMain} onPress={() => studio.commit((d) => applyModelAsset(d, asset.id))} accessibilityRole="radio" aria-checked={active} accessibilityLabel={`Use model ${asset.name}`} testID={`model-${asset.id}`}>
                    <Feather name={asset.source === 'ai' ? 'cpu' : 'box'} size={16} color={active ? colors.cyan : colors.textSecondary} />
                    <View style={{ flex: 1 }}>
                      <AppText variant="bodyMedium" numberOfLines={1}>
                        {asset.name}
                      </AppText>
                      <AppText variant="caption" tone="muted">
                        {asset.source === 'ai' ? 'AI generated' : 'Imported'}
                        {asset.bytes ? ` · ${formatBytes(asset.bytes)}` : ''}
                      </AppText>
                    </View>
                  </Pressable>
                  <Pressable onPress={() => onRemoveModel(asset)} hitSlop={8} accessibilityRole="button" accessibilityLabel={`Remove model ${asset.name}`} style={styles.remove}>
                    <Feather name="trash-2" size={15} color={colors.textMuted} />
                  </Pressable>
                </View>
              );
            })}
          </View>
        ) : (
          <Note>Turn your product photo into a 3D model with free AI (a full 360° model on a free GPU, or a volumetric model made on this device), or import a GLB.</Note>
        )}
        {modelError && p.form === 'model' ? (
          <AppText variant="caption" tone="danger" testID="model-error">
            {modelError}
          </AppText>
        ) : null}
      </Group>

      {m ? (
        <Group title="MODEL">
          <ChipGroup
            label="Materials"
            testIDPrefix="model-material"
            options={[
              { key: 'original', label: 'Original (scanned)' },
              { key: 'studio', label: 'Studio material' },
            ]}
            value={m.materialMode}
            onSelect={(k) => studio.commit((d) => (d.product.model ? { ...d, product: { ...d.product, model: { ...d.product.model, materialMode: k } } } : d))}
          />
          <Slider label="Size" value={m.scale} min={0.4} max={2.5} format={(v) => `${v.toFixed(2)}×`} {...setModel('scale')} testID="slider-model-scale" />
          <Slider label="Facing" value={m.yaw} min={-180} max={180} step={1} format={(v) => `${Math.round(v)}°`} {...setModel('yaw')} />
          <Slider label="Height" value={m.lift} min={-0.5} max={0.8} format={(v) => v.toFixed(2)} {...setModel('lift')} />
          <Note>Studio material keeps the model&apos;s texture and applies the Material tab&apos;s finish on top.</Note>
        </Group>
      ) : null}

      <Group title="PRODUCT PHOTO">
        <View style={{ flexDirection: 'row', gap: spacing.sm }}>
          <Button
            testID={hasPhoto ? 'studio-replace-photo' : 'studio-upload-photo'}
            label={hasPhoto ? 'Replace photo' : 'Upload photo'}
            icon={hasPhoto ? 'image' : 'upload'}
            variant={hasPhoto ? 'secondary' : 'primary'}
            size="md"
            loading={busy}
            disabled={busy}
            onPress={() => onPick('library')}
            style={{ flex: 1 }}
          />
          {Platform.OS !== 'web' ? <Button label="Camera" icon="camera" variant="secondary" size="md" disabled={busy} onPress={() => onPick('camera')} style={{ flex: 1 }} /> : null}
        </View>
        <ToggleRow
          label="Show photo on product"
          hint={hasPhoto ? 'Used as the face / label of the studio forms' : 'Upload a photo to wrap it on the form'}
          value={p.usePhoto && hasPhoto}
          disabled={!hasPhoto || p.form === 'model'}
          onChange={(v) => studio.commit((d) => ({ ...d, product: { ...d.product, usePhoto: v } }))}
        />
      </Group>
      <Group title="FORM">
        <ChipGroup
          label="Product form"
          testIDPrefix="form"
          options={formOptions}
          value={p.form}
          onSelect={(k) =>
            studio.commit((d) => {
              if (k !== 'model') return { ...d, product: { ...d.product, form: k } };
              const id = d.product.model?.assetId ?? models[0]?.id;
              return id ? applyModelAsset(d, id) : d;
            })
          }
        />
        <Note>Studio forms are parametric shapes with your photo applied; “3D model” shows the generated or imported mesh.</Note>
      </Group>
    </View>
  );
}

const styles = StyleSheet.create({
  modelRow: { flexDirection: 'row', alignItems: 'center', borderRadius: radii.md, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface },
  modelRowActive: { borderColor: colors.cyan, backgroundColor: colors.cyanSoft },
  modelMain: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: spacing.xs, padding: spacing.sm },
  remove: { padding: spacing.sm },
});
