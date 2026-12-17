import { Feather } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { router } from 'expo-router';
import { RefreshControl, ScrollView, StyleSheet, View } from 'react-native';
import Animated, { FadeInDown } from 'react-native-reanimated';

import { TAB_BAR_SPACE } from '@/components/navigation/TabBar';
import { ProjectCard } from '@/components/projects/ProjectCard';
import { useProjectActions } from '@/components/projects/useProjectActions';
import { AppText, Badge, Button, Card, EmptyState, IconButton, LogoMark, PressableScale, Screen, SectionHeader } from '@/components/ui';
import { useAuth } from '@/features/auth/AuthProvider';
import { useProjects } from '@/features/projects/ProjectsProvider';
import { PLANNED_CAPABILITIES } from '@/features/roadmap';
import { colors, gradients, radii, spacing } from '@/theme';

function greeting(date = new Date()): string {
  const h = date.getHours();
  if (h < 5) return 'Working late';
  if (h < 12) return 'Good morning';
  if (h < 18) return 'Good afternoon';
  return 'Good evening';
}

export default function Dashboard() {
  const { session } = useAuth();
  const { projects, isLoading, error, refresh, storage } = useProjects();
  const actions = useProjectActions();
  const recent = projects.slice(0, 8);
  const withPhoto = projects.filter((p) => p.sourceImagePath).length;
  const name = session?.mode === 'cloud' && session.email ? session.email.split('@')[0] : null;

  return (
    <Screen
      bottomInset={TAB_BAR_SPACE}
      refreshControl={<RefreshControl refreshing={isLoading && projects.length > 0} onRefresh={refresh} tintColor={colors.cyan} />}
    >
      <Animated.View entering={FadeInDown.duration(350)} style={styles.header}>
        <View style={styles.headerLeft}>
          <LogoMark size={40} />
          <View>
            <AppText variant="caption" tone="muted">
              {greeting()}
            </AppText>
            <AppText variant="heading" numberOfLines={1}>
              {name ? name : 'Your studio'}
            </AppText>
          </View>
        </View>
        <IconButton icon="settings" accessibilityLabel="Profile and settings" onPress={() => router.navigate('/profile')} />
      </Animated.View>

      <Animated.View entering={FadeInDown.delay(60).duration(400)}>
        <PressableScale
          testID="dashboard-create"
          accessibilityRole="button"
          accessibilityLabel="Create project"
          onPress={() => router.push('/new-project')}
          activeScale={0.98}
          style={styles.heroShadow}
        >
          <LinearGradient colors={['#2A1F5C', '#121A3A', '#0B2230']} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={styles.hero}>
            <LinearGradient
              colors={gradients.brandSubtle}
              start={{ x: 1, y: 0 }}
              end={{ x: 0, y: 1 }}
              style={StyleSheet.absoluteFill}
            />
            <View style={styles.heroOrbit} pointerEvents="none">
              <View style={[styles.orbitRing, { width: 220, height: 220 }]} />
              <View style={[styles.orbitRing, { width: 150, height: 150, borderStyle: 'dashed' }]} />
              <View style={styles.orbitCore}>
                <Feather name="box" size={30} color={colors.text} />
              </View>
            </View>
            <Badge label="New project" tone="cyan" />
            <AppText variant="title" style={{ marginTop: spacing.sm, maxWidth: 220 }}>
              Turn a product photo into a studio scene.
            </AppText>
            <View style={styles.heroCta}>
              <AppText variant="subheading">Create Project</AppText>
              <View style={styles.heroArrow}>
                <Feather name="arrow-right" size={18} color={colors.bg} />
              </View>
            </View>
          </LinearGradient>
        </PressableScale>
      </Animated.View>

      <Animated.View entering={FadeInDown.delay(120).duration(400)} style={styles.stats}>
        <Stat label="Projects" value={String(projects.length)} />
        <Stat label="With photo" value={String(withPhoto)} />
        <Stat label="Storage" value={storage === 'cloud' ? 'Cloud' : 'Device'} icon={storage === 'cloud' ? 'cloud' : 'smartphone'} />
      </Animated.View>

      <Animated.View entering={FadeInDown.delay(180).duration(400)} style={styles.section}>
        <SectionHeader
          title="Recent projects"
          actionLabel={projects.length > 0 ? 'View all' : undefined}
          onAction={() => router.navigate('/library')}
        />
        {error ? (
          <Card style={{ gap: spacing.sm }}>
            <AppText variant="bodyMedium" tone="danger">
              Couldn’t load projects
            </AppText>
            <AppText variant="caption" tone="secondary">
              {error}
            </AppText>
            <Button label="Try again" size="md" variant="secondary" onPress={refresh} />
          </Card>
        ) : recent.length === 0 ? (
          <Card padded={false}>
            <EmptyState
              icon="image"
              title={isLoading ? 'Loading…' : 'No projects yet'}
              message="Create your first project and add a product photo to bring it into the 3D studio."
            />
          </Card>
        ) : (
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={{ gap: spacing.sm, paddingRight: spacing.lg }}
            style={{ marginRight: -spacing.lg }}
          >
            {recent.map((p) => (
              <ProjectCard
                key={p.id}
                project={p}
                width={164}
                onOpen={() => router.push(`/studio/${p.id}`)}
                onMore={() => actions.open(p)}
              />
            ))}
          </ScrollView>
        )}
      </Animated.View>

      <Animated.View entering={FadeInDown.delay(240).duration(400)} style={styles.section}>
        <SectionHeader title="Coming to the studio" actionLabel="Roadmap" onAction={() => router.push('/roadmap')} />
        <View style={{ gap: spacing.sm }}>
          {PLANNED_CAPABILITIES.map((c) => (
            <View key={c.key} style={styles.planned} accessibilityLabel={`${c.title}. Planned, not yet available.`}>
              <View style={styles.plannedIcon}>
                <Feather name={c.icon} size={18} color={colors.textSecondary} />
              </View>
              <View style={{ flex: 1, gap: 2 }}>
                <AppText variant="bodyMedium">{c.title}</AppText>
                <AppText variant="caption" tone="muted" numberOfLines={2}>
                  {c.description}
                </AppText>
              </View>
              <Badge label="Planned" tone="accent" />
            </View>
          ))}
        </View>
      </Animated.View>

      {actions.element}
    </Screen>
  );
}

function Stat({ label, value, icon }: { label: string; value: string; icon?: keyof typeof Feather.glyphMap }) {
  return (
    <View style={styles.stat}>
      <View style={styles.statValue}>
        {icon ? <Feather name={icon} size={14} color={colors.cyan} /> : null}
        {/* Word values (e.g. "Device") use a smaller size so they fit narrow phones. */}
        <AppText variant={icon ? 'subheading' : 'heading'} numberOfLines={1} style={{ flexShrink: 1 }}>
          {value}
        </AppText>
      </View>
      <AppText variant="caption" tone="muted">
        {label}
      </AppText>
    </View>
  );
}

const styles = StyleSheet.create({
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: spacing.lg },
  headerLeft: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, flexShrink: 1 },
  heroShadow: {
    borderRadius: radii.xl,
    shadowColor: colors.accent,
    shadowOpacity: 0.3,
    shadowRadius: 30,
    shadowOffset: { width: 0, height: 14 },
  },
  hero: {
    borderRadius: radii.xl,
    padding: spacing.xl,
    minHeight: 236,
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.12)',
  },
  heroOrbit: { position: 'absolute', right: -50, top: -20, width: 220, height: 220, alignItems: 'center', justifyContent: 'center' },
  orbitRing: { position: 'absolute', borderRadius: 999, borderWidth: 1, borderColor: 'rgba(255,255,255,0.16)' },
  orbitCore: {
    width: 64,
    height: 64,
    borderRadius: radii.lg,
    backgroundColor: 'rgba(255,255,255,0.08)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.2)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  heroCta: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, marginTop: 'auto', paddingTop: spacing.lg },
  heroArrow: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: colors.text,
    alignItems: 'center',
    justifyContent: 'center',
  },
  stats: { flexDirection: 'row', gap: spacing.sm, marginTop: spacing.lg },
  stat: {
    flex: 1,
    padding: spacing.md,
    borderRadius: radii.lg,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    gap: 2,
  },
  statValue: { flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 26 },
  section: { marginTop: spacing.xxl },
  planned: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    padding: spacing.md,
    borderRadius: radii.lg,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: 'rgba(17,18,27,0.6)',
  },
  plannedIcon: {
    width: 40,
    height: 40,
    borderRadius: radii.sm,
    backgroundColor: 'rgba(255,255,255,0.05)',
    alignItems: 'center',
    justifyContent: 'center',
  },
});
