import { Feather } from '@expo/vector-icons';
import { StyleSheet, type StyleProp, type ViewStyle } from 'react-native';

import { useHaptics } from '@/hooks/useHaptics';
import { colors, radii } from '@/theme';

import { PressableScale } from './PressableScale';

export interface IconButtonProps {
  icon: keyof typeof Feather.glyphMap;
  onPress: () => void;
  accessibilityLabel: string;
  size?: number;
  tone?: 'default' | 'danger' | 'plain';
  style?: StyleProp<ViewStyle>;
  testID?: string;
  disabled?: boolean;
}

export function IconButton({ icon, onPress, accessibilityLabel, size = 44, tone = 'default', style, testID, disabled }: IconButtonProps) {
  const haptics = useHaptics();
  return (
    <PressableScale
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      hitSlop={6}
      disabled={disabled}
      onPress={() => {
        haptics.tap();
        onPress();
      }}
      activeScale={0.9}
      style={[
        styles.base,
        { width: size, height: size, borderRadius: radii.pill },
        tone === 'plain' ? styles.plain : null,
        style,
      ]}
    >
      <Feather name={icon} size={Math.round(size * 0.43)} color={tone === 'danger' ? colors.danger : colors.text} />
    </PressableScale>
  );
}

const styles = StyleSheet.create({
  base: {
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(255,255,255,0.06)',
    borderWidth: 1,
    borderColor: colors.border,
  },
  plain: { backgroundColor: 'transparent', borderWidth: 0 },
});
