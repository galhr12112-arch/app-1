import { Text, type TextProps, type TextStyle } from 'react-native';

import { colors, type as typeScale } from '@/theme';

type Variant = keyof typeof typeScale;
type Tone = 'primary' | 'secondary' | 'muted' | 'accent' | 'danger' | 'success';

const toneColor: Record<Tone, string> = {
  primary: colors.text,
  secondary: colors.textSecondary,
  muted: colors.textMuted,
  accent: colors.cyan,
  danger: colors.danger,
  success: colors.success,
};

export interface AppTextProps extends TextProps {
  variant?: Variant;
  tone?: Tone;
  align?: TextStyle['textAlign'];
}

export function AppText({ variant = 'body', tone = 'primary', align, style, ...rest }: AppTextProps) {
  return (
    <Text
      maxFontSizeMultiplier={1.4}
      style={[typeScale[variant], { color: toneColor[tone], textAlign: align }, style]}
      {...rest}
    />
  );
}
