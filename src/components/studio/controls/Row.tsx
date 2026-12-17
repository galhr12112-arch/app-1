import type { ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';

import { AppText, Toggle } from '@/components/ui';
import { spacing } from '@/theme';

export function ToggleRow({ label, hint, value, onChange, disabled, testID }: { label: string; hint?: string; value: boolean; onChange: (v: boolean) => void; disabled?: boolean; testID?: string }) {
  return (
    <View style={[styles.row, disabled && { opacity: 0.5 }]}>
      <View style={{ flex: 1, gap: 2 }}>
        <AppText variant="bodyMedium">{label}</AppText>
        {hint ? (
          <AppText variant="caption" tone="muted">
            {hint}
          </AppText>
        ) : null}
      </View>
      <Toggle value={value} onValueChange={onChange} disabled={disabled} accessibilityLabel={label} testID={testID} />
    </View>
  );
}

export function Group({ title, children, right }: { title: string; children: ReactNode; right?: ReactNode }) {
  return (
    <View style={styles.group}>
      <View style={styles.titleRow}>
        <AppText variant="overline" tone="muted">
          {title}
        </AppText>
        {right}
      </View>
      {children}
    </View>
  );
}

export function Note({ children }: { children: ReactNode }) {
  return (
    <AppText variant="caption" tone="muted">
      {children}
    </AppText>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, minHeight: 44 },
  group: { gap: spacing.sm },
  titleRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
});
