import { Platform, Switch, type SwitchProps } from 'react-native';

import { colors } from '@/theme';

/** Brand-styled switch. react-native-web needs `activeThumbColor`, which isn't in RN's types. */
export function Toggle(props: Omit<SwitchProps, 'trackColor' | 'thumbColor'>) {
  const webProps = Platform.OS === 'web' ? ({ activeThumbColor: '#FFFFFF' } as object) : {};
  return (
    <Switch
      trackColor={{ true: colors.accent, false: colors.surfacePressed }}
      thumbColor="#FFFFFF"
      ios_backgroundColor={colors.surfacePressed}
      {...webProps}
      {...props}
    />
  );
}
