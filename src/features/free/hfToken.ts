import AsyncStorage from '@react-native-async-storage/async-storage';
import { useCallback, useEffect, useState } from 'react';

/**
 * Optional free Hugging Face access token. Kept only on this device and sent only to Hugging
 * Face, to raise the free GPU allowance. Users create one at huggingface.co/settings/tokens
 * ("Read" access is enough); no payment or subscription is involved.
 */
const KEY = 'spin3d.hfToken.v1';

export const isHfToken = (t: string) => /^hf_[A-Za-z0-9]{20,}$/.test(t.trim());

export function useHfToken() {
  const [token, setToken] = useState<string | null>(null);
  const [loaded, setLoaded] = useState(false);
  useEffect(() => {
    AsyncStorage.getItem(KEY).then(
      (v) => {
        setToken(v && isHfToken(v) ? v : null);
        setLoaded(true);
      },
      () => setLoaded(true),
    );
  }, []);
  const save = useCallback(async (value: string | null) => {
    const v = value?.trim() || null;
    if (v && !isHfToken(v)) throw new Error('That does not look like a Hugging Face token (it starts with hf_).');
    if (v) await AsyncStorage.setItem(KEY, v);
    else await AsyncStorage.removeItem(KEY);
    setToken(v);
  }, []);
  return { token, loaded, save };
}
