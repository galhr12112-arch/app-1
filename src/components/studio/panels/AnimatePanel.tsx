import { Feather } from '@expo/vector-icons';
import { Pressable, StyleSheet, View } from 'react-native';

import { AppText, Button, IconButton } from '@/components/ui';
import { DURATION_LIMITS, MAX_KEYFRAMES, SPEED_LIMITS } from '@/features/studio/scene';
import { buildCinematicMove, CINEMATIC_MOVES, newKeyframeId } from '@/features/studio/timeline';
import type { AnimationSettings, Easing, Keyframe } from '@/features/studio/types';
import { usePlayerState, type StudioDocument } from '@/features/studio/useStudioDocument';
import { colors, radii, spacing } from '@/theme';

import { ChipGroup } from '../controls/Chips';
import { Group, Note, ToggleRow } from '../controls/Row';
import { Slider } from '../controls/Slider';

const EASINGS: { key: Easing; label: string }[] = [
  { key: 'smooth', label: 'Smooth' },
  { key: 'easeInOut', label: 'Ease' },
  { key: 'linear', label: 'Linear' },
];

export function AnimatePanel({ studio }: { studio: StudioDocument }) {
  const { engine } = studio;
  const { time, playing } = usePlayerState(engine);
  const a = studio.doc.animation;
  const hasTimeline = a.keyframes.length >= 2;

  const set = <K extends keyof AnimationSettings>(key: K) => ({
    onChange: (v: AnimationSettings[K]) => studio.preview((d) => ({ ...d, animation: { ...d.animation, [key]: v } })),
    onCommit: (v: AnimationSettings[K]) => studio.commit((d) => ({ ...d, animation: { ...d.animation, [key]: v } })),
  });
  const setKeyframes = (keyframes: Keyframe[]) => studio.commit((d) => ({ ...d, animation: { ...d.animation, keyframes } }));

  const addKeyframe = () => {
    const t = Number(Math.min(a.duration, time).toFixed(2));
    const kf: Keyframe = { id: newKeyframeId(), time: t, camera: engine.camera.view, productYaw: Math.round(engine.productYaw * 10) / 10 };
    const rest = a.keyframes.filter((k) => Math.abs(k.time - t) > 0.05);
    setKeyframes([...rest, kf].sort((x, y) => x.time - y.time).slice(0, MAX_KEYFRAMES));
    // Move the playhead forward so the next capture lands on a new time.
    engine.player.seek(Math.min(a.duration, t + a.duration / 4));
  };

  const applyMove = (key: (typeof CINEMATIC_MOVES)[number]['key']) => {
    setKeyframes(buildCinematicMove(key, engine.camera.view, a.duration));
    engine.player.seek(0);
    engine.player.play();
    engine.requestFrame();
  };

  const togglePlay = () => {
    if (!hasTimeline) return;
    engine.player.toggle();
    engine.requestFrame();
  };

  return (
    <View style={{ gap: spacing.lg }}>
      <Group title="TURNTABLE">
        <ToggleRow label="Auto 360° rotation" hint={hasTimeline ? 'Paused while a keyframe timeline exists' : 'Spins the product on its turntable'} value={a.autoRotate} onChange={(v) => studio.commit((d) => ({ ...d, animation: { ...d.animation, autoRotate: v } }))} testID="toggle-autorotate" />
        <Slider label="Speed" value={a.rotationSpeed} min={SPEED_LIMITS[0]} max={SPEED_LIMITS[1]} step={1} format={(v) => `${Math.round(v)}°/s`} disabled={!a.autoRotate} {...set('rotationSpeed')} />
      </Group>

      <Group title="CINEMATIC MOVES">
        <View style={styles.moves}>
          {CINEMATIC_MOVES.map((m) => (
            <Pressable key={m.key} onPress={() => applyMove(m.key)} style={styles.move} accessibilityRole="button" accessibilityLabel={`${m.label}. ${m.description}`} testID={`move-${m.key}`}>
              <AppText variant="bodyMedium">{m.label}</AppText>
              <AppText variant="caption" tone="muted" numberOfLines={2}>
                {m.description}
              </AppText>
            </Pressable>
          ))}
        </View>
        <Note>A move replaces the keyframes below; you can then edit them.</Note>
      </Group>

      <Group title="TIMELINE">
        <View style={styles.transport}>
          <IconButton icon="skip-back" accessibilityLabel="Rewind" size={40} onPress={() => engine.player.seek(0)} />
          <IconButton icon={playing ? 'pause' : 'play'} accessibilityLabel={playing ? 'Pause' : 'Play'} size={48} disabled={!hasTimeline} onPress={togglePlay} testID="timeline-play" />
          <AppText variant="caption" tone="secondary" style={{ fontVariant: ['tabular-nums'], marginLeft: 'auto' }}>
            {time.toFixed(1)}s / {a.duration.toFixed(0)}s
          </AppText>
        </View>
        <Slider label="Playhead" value={Math.min(time, a.duration)} min={0} max={a.duration} step={0.05} format={(v) => `${v.toFixed(1)}s`} onChange={(v) => { engine.interrupt(); engine.player.seek(v); engine.requestFrame(); }} onCommit={(v) => engine.player.seek(v)} />
        <View style={styles.track} accessibilityLabel={`${a.keyframes.length} keyframes`}>
          {a.keyframes.map((k) => (
            <View key={k.id} style={[styles.diamond, { left: `${(k.time / a.duration) * 100}%` }]} />
          ))}
        </View>
        <Slider label="Duration" value={a.duration} min={DURATION_LIMITS[0]} max={DURATION_LIMITS[1]} step={1} format={(v) => `${v}s`} {...set('duration')} />
        <ToggleRow label="Loop" value={a.loop} onChange={(v) => studio.commit((d) => ({ ...d, animation: { ...d.animation, loop: v } }))} />
        <AppText variant="caption" tone="secondary">
          Interpolation
        </AppText>
        <ChipGroup label="Interpolation" options={EASINGS} value={a.easing} onSelect={(k) => studio.commit((d) => ({ ...d, animation: { ...d.animation, easing: k } }))} />
      </Group>

      <Group title={`KEYFRAMES (${a.keyframes.length}/${MAX_KEYFRAMES})`} right={a.keyframes.length ? <Pressable onPress={() => setKeyframes([])} accessibilityRole="button"><AppText variant="caption" tone="muted">Clear all</AppText></Pressable> : undefined}>
        <Button label="Add keyframe at playhead" icon="plus" variant="secondary" size="md" disabled={a.keyframes.length >= MAX_KEYFRAMES} onPress={addKeyframe} testID="add-keyframe" />
        {a.keyframes.length === 0 ? <Note>Frame a shot, scrub the playhead and add keyframes — the camera glides between them. Two or more keyframes make a timeline.</Note> : null}
        {a.keyframes.map((k, i) => (
          <View key={k.id} style={styles.kf}>
            <Feather name="disc" size={14} color={colors.cyan} />
            <Pressable style={{ flex: 1 }} onPress={() => { engine.interrupt(); engine.player.seek(k.time); engine.requestFrame(); }} accessibilityRole="button" accessibilityLabel={`Jump to keyframe ${i + 1} at ${k.time.toFixed(1)} seconds`}>
              <AppText variant="bodyMedium">Key {i + 1} · {k.time.toFixed(1)}s</AppText>
              <AppText variant="caption" tone="muted">
                {Math.round(k.camera.azimuth)}° around · {k.camera.distance.toFixed(1)} m · {Math.round(k.camera.fov)}° fov
              </AppText>
            </Pressable>
            <IconButton icon="trash-2" tone="plain" size={36} accessibilityLabel={`Delete keyframe ${i + 1}`} onPress={() => setKeyframes(a.keyframes.filter((x) => x.id !== k.id))} />
          </View>
        ))}
      </Group>
    </View>
  );
}

const styles = StyleSheet.create({
  moves: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.xs },
  move: { flexBasis: '48%', flexGrow: 1, padding: spacing.sm, borderRadius: radii.md, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface, gap: 2 },
  transport: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  track: { height: 12, marginHorizontal: 11, marginTop: -6 },
  diamond: { position: 'absolute', top: 2, width: 8, height: 8, marginLeft: -4, backgroundColor: colors.cyan, transform: [{ rotate: '45deg' }] },
  kf: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, paddingVertical: 4 },
});
