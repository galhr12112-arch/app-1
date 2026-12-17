import { Feather } from '@expo/vector-icons';
import { router } from 'expo-router';
import { useMemo, useState } from 'react';
import { FlatList, Pressable, RefreshControl, StyleSheet, TextInput, useWindowDimensions, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { TAB_BAR_SPACE } from '@/components/navigation/TabBar';
import { ProjectCard } from '@/components/projects/ProjectCard';
import { useProjectActions } from '@/components/projects/useProjectActions';
import { AmbientBackground, AppText, Button, EmptyState } from '@/components/ui';
import { useProjects } from '@/features/projects/ProjectsProvider';
import { filterProjects, sortProjects, type ProjectSort } from '@/features/projects/validation';
import { colors, fonts, layout, radii, spacing } from '@/theme';

const SORTS: { key: ProjectSort; label: string }[] = [
  { key: 'recent', label: 'Recent' },
  { key: 'name', label: 'Name' },
  { key: 'created', label: 'Created' },
];

export default function Library() {
  const { projects, isLoading, error, refresh } = useProjects();
  const actions = useProjectActions();
  const { width } = useWindowDimensions();
  const [query, setQuery] = useState('');
  const [sort, setSort] = useState<ProjectSort>('recent');

  const visible = useMemo(() => sortProjects(filterProjects(projects, query), sort), [projects, query, sort]);
  const contentWidth = Math.min(width, layout.maxContentWidth) - layout.screenPadding * 2;
  const cardWidth = (contentWidth - spacing.sm) / 2;

  const header = (
    <View style={{ gap: spacing.md, marginBottom: spacing.md }}>
      <View style={styles.titleRow}>
        <AppText variant="title">Library</AppText>
        <AppText variant="caption" tone="muted">
          {projects.length} {projects.length === 1 ? 'project' : 'projects'}
        </AppText>
      </View>
      <View style={styles.search}>
        <Feather name="search" size={17} color={colors.textMuted} />
        <TextInput
          testID="library-search"
          value={query}
          onChangeText={setQuery}
          placeholder="Search projects"
          placeholderTextColor={colors.textMuted}
          style={styles.searchInput}
          keyboardAppearance="dark"
          returnKeyType="search"
          accessibilityLabel="Search projects"
          clearButtonMode="while-editing"
        />
      </View>
      <View style={styles.sorts} accessibilityRole="tablist">
        {SORTS.map((s) => (
          <Pressable
            key={s.key}
            testID={`library-sort-${s.key}`}
            onPress={() => setSort(s.key)}
            accessibilityRole="tab"
            accessibilityState={{ selected: sort === s.key }}
            style={[styles.sort, sort === s.key && styles.sortActive]}
          >
            <AppText variant="caption" tone={sort === s.key ? 'primary' : 'muted'}>
              {s.label}
            </AppText>
          </Pressable>
        ))}
      </View>
      {error ? (
        <AppText variant="caption" tone="danger">
          {error}
        </AppText>
      ) : null}
    </View>
  );

  return (
    <View style={{ flex: 1 }}>
      <AmbientBackground />
      <SafeAreaView edges={['top']} style={{ flex: 1 }}>
        <FlatList
          testID="library-list"
          data={visible}
          keyExtractor={(p) => p.id}
          numColumns={2}
          key="grid"
          ListHeaderComponent={header}
          columnWrapperStyle={{ gap: spacing.sm }}
          contentContainerStyle={[styles.content, { paddingBottom: TAB_BAR_SPACE + spacing.xxl }]}
          ItemSeparatorComponent={() => <View style={{ height: spacing.sm }} />}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="on-drag"
          showsVerticalScrollIndicator={false}
          refreshControl={<RefreshControl refreshing={isLoading && projects.length > 0} onRefresh={refresh} tintColor={colors.cyan} />}
          renderItem={({ item }) => (
            <ProjectCard project={item} width={cardWidth} onOpen={() => router.push(`/studio/${item.id}`)} onMore={() => actions.open(item)} />
          )}
          ListEmptyComponent={
            projects.length === 0 ? (
              <EmptyState
                icon="folder"
                title={isLoading ? 'Loading…' : 'Your library is empty'}
                message="Projects you create appear here, ready to open, rename or delete."
                action={!isLoading ? <Button label="Create project" icon="plus" onPress={() => router.push('/new-project')} /> : undefined}
              />
            ) : (
              <EmptyState icon="search" title="No matches" message={`Nothing matches “${query.trim()}”.`} />
            )
          }
        />
      </SafeAreaView>
      {actions.element}
    </View>
  );
}

const styles = StyleSheet.create({
  content: {
    width: '100%',
    maxWidth: layout.maxContentWidth,
    alignSelf: 'center',
    paddingHorizontal: layout.screenPadding,
    paddingTop: spacing.sm,
  },
  titleRow: { flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between' },
  search: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
    height: 48,
    paddingHorizontal: spacing.md,
    borderRadius: radii.md,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
  },
  searchInput: { flex: 1, height: '100%', color: colors.text, fontFamily: fonts.bodyMedium, fontSize: 15 },
  sorts: { flexDirection: 'row', gap: spacing.xs },
  sort: {
    paddingHorizontal: spacing.md,
    height: 32,
    justifyContent: 'center',
    borderRadius: radii.pill,
    borderWidth: 1,
    borderColor: colors.border,
  },
  sortActive: { backgroundColor: colors.surfaceRaised, borderColor: colors.borderStrong },
});
