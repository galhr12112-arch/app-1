import 'react-native-url-polyfill/auto';

import AsyncStorage from '@react-native-async-storage/async-storage';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { AppState, Platform } from 'react-native';

import { config } from './config';

/**
 * Supabase client, or null when the app runs without cloud configuration.
 * Callers must handle the null case (the app then works in on-device mode).
 */
export const supabase: SupabaseClient | null = config.isCloudConfigured
  ? createClient(config.supabaseUrl, config.supabaseAnonKey, {
      auth: {
        // On web supabase-js uses localStorage; on native we persist via AsyncStorage.
        storage: Platform.OS === 'web' ? undefined : AsyncStorage,
        autoRefreshToken: true,
        persistSession: true,
        detectSessionInUrl: false,
      },
    })
  : null;

// Refresh tokens only while the app is in the foreground (recommended for React Native).
if (supabase && Platform.OS !== 'web') {
  AppState.addEventListener('change', (state) => {
    if (state === 'active') supabase.auth.startAutoRefresh();
    else supabase.auth.stopAutoRefresh();
  });
}
