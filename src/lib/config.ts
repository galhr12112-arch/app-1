/**
 * Public runtime configuration.
 *
 * Only EXPO_PUBLIC_* variables are inlined into the bundle. The Supabase anon key is
 * designed to be public: data is protected by the Row Level Security policies in
 * supabase/migrations. Never put a service-role key in an EXPO_PUBLIC_* variable.
 */
const supabaseUrl = process.env.EXPO_PUBLIC_SUPABASE_URL?.trim() ?? '';
const supabaseAnonKey = process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY?.trim() ?? '';

export const config = {
  supabaseUrl,
  supabaseAnonKey,
  /** True when both Supabase variables are present, enabling accounts and cloud sync. */
  isCloudConfigured: /^https:\/\//.test(supabaseUrl) && supabaseAnonKey.length > 20,
  storageBucket: 'project-media',
} as const;
