import { StyleSheet, View } from 'react-native';

import { spacing } from '@/theme';

import { Button } from './Button';
import { Dialog } from './Dialog';

export interface ConfirmDialogProps {
  visible: boolean;
  title: string;
  message: string;
  confirmLabel: string;
  destructive?: boolean;
  loading?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}

export function ConfirmDialog({ visible, title, message, confirmLabel, destructive, loading, onConfirm, onCancel }: ConfirmDialogProps) {
  return (
    <Dialog visible={visible} onClose={onCancel} title={title} message={message} testID="confirm-dialog">
      <View style={styles.row}>
        <Button label="Cancel" variant="secondary" size="md" onPress={onCancel} style={styles.flex} />
        <Button
          testID="confirm-dialog-confirm"
          label={confirmLabel}
          variant={destructive ? 'danger' : 'primary'}
          size="md"
          loading={loading}
          onPress={onConfirm}
          style={styles.flex}
        />
      </View>
    </Dialog>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', gap: spacing.sm },
  flex: { flex: 1 },
});
