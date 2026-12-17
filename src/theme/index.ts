/**
 * SPIN3D design tokens. Every screen pulls colour, type and spacing from here
 * so the visual language stays consistent.
 */
export const colors = {
  bg: '#07070B',
  bgElevated: '#0C0D14',
  surface: '#11121B',
  surfaceRaised: '#181A27',
  surfacePressed: '#1E2030',
  border: 'rgba(255,255,255,0.07)',
  borderStrong: 'rgba(255,255,255,0.14)',
  text: '#F3F4F8',
  textSecondary: '#A6A9BC',
  textMuted: '#6D7086',
  accent: '#8B6CFF',
  accentSoft: 'rgba(139,108,255,0.14)',
  cyan: '#3FD8F2',
  cyanSoft: 'rgba(63,216,242,0.12)',
  success: '#3DDC97',
  warning: '#FFB547',
  danger: '#FF5C7A',
  dangerSoft: 'rgba(255,92,122,0.12)',
  overlay: 'rgba(4,4,8,0.72)',
} as const;

export const gradients = {
  brand: ['#8B6CFF', '#5B7CFF', '#3FD8F2'] as const,
  brandSubtle: ['rgba(139,108,255,0.28)', 'rgba(63,216,242,0.10)'] as const,
  surface: ['#161827', '#0E0F18'] as const,
  stage: ['#141526', '#08080E'] as const,
  fadeBottom: ['rgba(7,7,11,0)', 'rgba(7,7,11,0.96)'] as const,
};

export const fonts = {
  display: 'SpaceGrotesk_600SemiBold',
  displayBold: 'SpaceGrotesk_700Bold',
  body: 'Inter_400Regular',
  bodyMedium: 'Inter_500Medium',
  bodySemibold: 'Inter_600SemiBold',
} as const;

export const spacing = {
  xxs: 4,
  xs: 8,
  sm: 12,
  md: 16,
  lg: 20,
  xl: 24,
  xxl: 32,
  xxxl: 48,
} as const;

export const radii = {
  sm: 10,
  md: 14,
  lg: 20,
  xl: 28,
  pill: 999,
} as const;

export const type = {
  hero: { fontFamily: fonts.displayBold, fontSize: 40, lineHeight: 44, letterSpacing: -1.2 },
  title: { fontFamily: fonts.display, fontSize: 28, lineHeight: 34, letterSpacing: -0.6 },
  heading: { fontFamily: fonts.display, fontSize: 20, lineHeight: 26, letterSpacing: -0.3 },
  subheading: { fontFamily: fonts.bodySemibold, fontSize: 16, lineHeight: 22 },
  body: { fontFamily: fonts.body, fontSize: 15, lineHeight: 22 },
  bodyMedium: { fontFamily: fonts.bodyMedium, fontSize: 15, lineHeight: 22 },
  caption: { fontFamily: fonts.bodyMedium, fontSize: 13, lineHeight: 18 },
  overline: { fontFamily: fonts.bodySemibold, fontSize: 11, lineHeight: 14, letterSpacing: 1.4 },
} as const;

/** Horizontal padding for screen content; also the max content width on large phones/tablets. */
export const layout = {
  screenPadding: spacing.lg,
  maxContentWidth: 560,
  tabBarHeight: 64,
} as const;
