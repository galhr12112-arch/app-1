/**
 * Public runtime configuration.
 *
 * Only EXPO_PUBLIC_* variables are inlined into the bundle. The Supabase anon key is
 * designed to be public: data is protected by the Row Level Security policies in
 * supabase/migrations. Never put a service-role key in an EXPO_PUBLIC_* variable.
 */
const supabaseUrl = process.env.EXPO_PUBLIC_SUPABASE_URL?.trim() ?? '';
const supabaseAnonKey = process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY?.trim() ?? '';

/**
 * Refuses keys that must never ship in an app: a legacy service_role JWT or a new-style
 * secret key (sb_secret_…). Either would bypass Row Level Security for every user.
 */
export function isPublicSupabaseKey(key: string): boolean {
  if (!key) return false;
  if (key.startsWith('sb_secret_')) return false;
  const parts = key.split('.');
  if (parts.length === 3) {
    try {
      const b64 = parts[1].replace(/-/g, '+').replace(/_/g, '/');
      const payload = JSON.parse(globalThis.atob(b64 + '='.repeat((4 - (b64.length % 4)) % 4))) as { role?: string };
      if (payload.role === 'service_role') return false;
    } catch {
      return false;
    }
  }
  return true;
}

const keyIsPublic = isPublicSupabaseKey(supabaseAnonKey);
if (supabaseAnonKey && !keyIsPublic) {
  console.error('EXPO_PUBLIC_SUPABASE_ANON_KEY holds a secret (service-role) key. Cloud mode is disabled. Use the anon / publishable key.');
}

export const config = {
  supabaseUrl,
  supabaseAnonKey,
  /** True when both Supabase variables are present, enabling accounts and cloud sync. */
  isCloudConfigured: /^https:\/\//.test(supabaseUrl) && supabaseAnonKey.length > 20 && keyIsPublic,
  storageBucket: 'project-media',
} as const;

/** Public legal pages (also served with the web app under /legal/). */
export const LEGAL_URLS = {
  privacy: 'https://galhr12112-arch.github.io/app-1/legal/privacy.html',
  support: 'https://galhr12112-arch.github.io/app-1/legal/support.html',
} as const;
