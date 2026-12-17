import { Platform, View } from 'react-native';

import { Button } from '@/components/ui';
import { PRODUCT_FORMS } from '@/features/studio/presets';
import type { StudioDocument } from '@/features/studio/useStudioDocument';
import { spacing } from '@/theme';

import { ChipGroup } from '../controls/Chips';
import { Group, Note, ToggleRow } from '../controls/Row';

export interface ProductPanelProps {
  studio: StudioDocument;
  hasPhoto: boolean;
  busy: boolean;
  onPick: (source: 'library' | 'camera') => void;
}

export function ProductPanel({ studio, hasPhoto, busy, onPick }: ProductPanelProps) {
  const p = studio.doc.product;
  return (
    <View style={{ gap: spacing.lg }}>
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
          hint={hasPhoto ? 'Used as the face / label of the form' : 'Upload a photo to wrap it on the form'}
          value={p.usePhoto && hasPhoto}
          disabled={!hasPhoto}
          onChange={(v) => studio.commit((d) => ({ ...d, product: { ...d.product, usePhoto: v } }))}
        />
      </Group>
      <Group title="FORM">
        <ChipGroup
          label="Product form"
          testIDPrefix="form"
          options={PRODUCT_FORMS}
          value={p.form}
          onSelect={(k) => studio.commit((d) => ({ ...d, product: { ...d.product, form: k } }))}
        />
        <Note>These are parametric studio forms with your photo applied. Generating a true 3D model from the photo (AI image-to-3D) is planned for Phase 3 and is not part of this build.</Note>
      </Group>
    </View>
  );
}
