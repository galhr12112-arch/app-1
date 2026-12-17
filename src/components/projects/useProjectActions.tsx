import { router } from 'expo-router';
import { useCallback, useState } from 'react';

import { ActionSheet, ConfirmDialog } from '@/components/ui';
import { useProjects } from '@/features/projects/ProjectsProvider';
import { errorMessage } from '@/lib/errors';
import type { Project } from '@/features/projects/types';
import { useHaptics } from '@/hooks/useHaptics';
import { useToast } from '@/components/feedback/Toast';
import { formatRelative } from '@/lib/format';

import { RenameProjectDialog } from './RenameProjectDialog';

type Mode = 'menu' | 'rename' | 'delete' | null;

/**
 * Open / rename / delete flow for a project, shared by the dashboard, library and studio.
 * Returns `open(project)` to show the menu, plus direct `rename`/`confirmDelete` entry points.
 */
export function useProjectActions(options: { onDeleted?: () => void; showOpen?: boolean } = {}) {
  const { rename, remove } = useProjects();
  const toast = useToast();
  const haptics = useHaptics();
  const [target, setTarget] = useState<Project | null>(null);
  const [mode, setMode] = useState<Mode>(null);
  const [deleting, setDeleting] = useState(false);
  const { onDeleted, showOpen = true } = options;

  const open = useCallback((p: Project) => {
    setTarget(p);
    setMode('menu');
  }, []);
  const startRename = useCallback((p: Project) => {
    setTarget(p);
    setMode('rename');
  }, []);
  const confirmDelete = useCallback((p: Project) => {
    setTarget(p);
    setMode('delete');
  }, []);
  const close = () => setMode(null);

  const element = (
    <>
      <ActionSheet
        visible={mode === 'menu'}
        title={target?.name}
        subtitle={target ? `Edited ${formatRelative(target.updatedAt)}` : undefined}
        onClose={close}
        actions={[
          ...(showOpen
            ? [{ key: 'open', label: 'Open in Studio', icon: 'arrow-up-right' as const, onPress: () => target && router.push(`/studio/${target.id}`) }]
            : []),
          { key: 'rename', label: 'Rename', icon: 'edit-3', onPress: () => setTimeout(() => setMode('rename'), 250) },
          { key: 'delete', label: 'Delete project', icon: 'trash-2', destructive: true, onPress: () => setTimeout(() => setMode('delete'), 250) },
        ]}
      />
      <RenameProjectDialog
        visible={mode === 'rename'}
        currentName={target?.name ?? ''}
        onCancel={close}
        onSubmit={async (name) => {
          if (!target) return;
          await rename(target.id, name);
          haptics.success();
          toast.show('Project renamed');
          close();
        }}
      />
      <ConfirmDialog
        visible={mode === 'delete'}
        title="Delete this project?"
        message={`“${target?.name ?? ''}” and its photo will be permanently removed. This can’t be undone.`}
        confirmLabel="Delete"
        destructive
        loading={deleting}
        onCancel={close}
        onConfirm={async () => {
          if (!target) return;
          setDeleting(true);
          try {
            await remove(target.id);
            haptics.warning();
            toast.show('Project deleted');
            close();
            onDeleted?.();
          } catch (e) {
            toast.show(errorMessage(e), 'error');
          } finally {
            setDeleting(false);
          }
        }}
      />
    </>
  );

  return { open, startRename, confirmDelete, element };
}
