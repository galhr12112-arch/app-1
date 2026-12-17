import { useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { Button, Dialog, TextField } from '@/components/ui';
import { PROJECT_NAME_MAX, validateProjectName } from '@/features/projects/validation';
import { errorMessage } from '@/lib/errors';
import { spacing } from '@/theme';

export interface RenameProjectDialogProps {
  visible: boolean;
  currentName: string;
  onCancel: () => void;
  onSubmit: (name: string) => Promise<void>;
}

export function RenameProjectDialog({ visible, currentName, onCancel, onSubmit }: RenameProjectDialogProps) {
  // The form mounts fresh each time the dialog opens, so it always starts from the current name.
  return (
    <Dialog visible={visible} onClose={onCancel} title="Rename project" testID="rename-dialog">
      <RenameForm currentName={currentName} onCancel={onCancel} onSubmit={onSubmit} />
    </Dialog>
  );
}

function RenameForm({ currentName, onCancel, onSubmit }: Omit<RenameProjectDialogProps, 'visible'>) {
  const [value, setValue] = useState(currentName);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const submit = async () => {
    const result = validateProjectName(value);
    if (!result.ok) return setError(result.error);
    if (result.value === currentName) return onCancel();
    setSaving(true);
    try {
      await onSubmit(result.value);
    } catch (e) {
      setError(errorMessage(e));
      setSaving(false);
    }
  };

  return (
    <>
      <TextField
        testID="rename-input"
        label="Project name"
        value={value}
        onChangeText={(t) => {
          setValue(t);
          if (error) setError(null);
        }}
        maxLength={PROJECT_NAME_MAX + 10}
        autoFocus
        selectTextOnFocus
        returnKeyType="done"
        onSubmitEditing={submit}
        error={error}
      />
      <View style={styles.row}>
        <Button label="Cancel" variant="secondary" size="md" onPress={onCancel} style={styles.flex} />
        <Button testID="rename-save" label="Save" size="md" loading={saving} onPress={submit} style={styles.flex} />
      </View>
    </>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', gap: spacing.sm },
  flex: { flex: 1 },
});
