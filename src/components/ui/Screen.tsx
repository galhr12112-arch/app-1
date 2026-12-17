import type { ReactNode } from 'react';
import { ScrollView, StyleSheet, View, type ScrollViewProps, type StyleProp, type ViewStyle } from 'react-native';
import { SafeAreaView, type Edge } from 'react-native-safe-area-context';

import { colors, layout, spacing } from '@/theme';

import { AmbientBackground } from './AmbientBackground';

export interface ScreenProps {
  children: ReactNode;
  scroll?: boolean;
  edges?: Edge[];
  contentStyle?: StyleProp<ViewStyle>;
  /** Extra bottom space, e.g. to clear the floating tab bar. */
  bottomInset?: number;
  refreshControl?: ScrollViewProps['refreshControl'];
  ambient?: boolean;
}

/** Base screen: dark background, ambient glow, safe areas and a centred max-width column. */
export function Screen({ children, scroll = true, edges = ['top'], contentStyle, bottomInset = 0, refreshControl, ambient = true }: ScreenProps) {
  const inner = [styles.content, { paddingBottom: spacing.xxl + bottomInset }, contentStyle];
  return (
    <View style={styles.root}>
      {ambient ? <AmbientBackground /> : null}
      <SafeAreaView edges={edges} style={styles.root}>
        {scroll ? (
          <ScrollView
            contentContainerStyle={inner}
            showsVerticalScrollIndicator={false}
            keyboardShouldPersistTaps="handled"
            refreshControl={refreshControl}
          >
            {children}
          </ScrollView>
        ) : (
          <View style={[inner, styles.root]}>{children}</View>
        )}
      </SafeAreaView>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: 'transparent' },
  content: {
    width: '100%',
    maxWidth: layout.maxContentWidth,
    alignSelf: 'center',
    paddingHorizontal: layout.screenPadding,
    paddingTop: spacing.sm,
  },
});

export const screenBackground = colors.bg;
