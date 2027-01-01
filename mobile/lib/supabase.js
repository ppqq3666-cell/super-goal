import { createClient } from '@supabase/supabase-js';
import * as SecureStore from 'expo-secure-store';

const SUPABASE_URL = 'https://awhcwgjkgduidsxxgdga.supabase.co';
const SUPABASE_PUBLISHABLE_KEY = 'sb_publishable_r-FdswMDI6IxUFHtyoCDsw_37ifr_gI';

const CHUNK_SIZE = 1800;
const secureSessionStorage = {
  async getItem(key) {
    const countValue = await SecureStore.getItemAsync(key + ':parts');
    if (countValue) {
      const count = Number(countValue);
      if (!Number.isInteger(count) || count < 1 || count > 20) return null;
      const chunks = await Promise.all(
        Array.from({ length: count }, (_, i) => SecureStore.getItemAsync(key + ':' + i))
      );
      if (chunks.some((part) => part === null)) return null;
      return chunks.join('');
    }
    return SecureStore.getItemAsync(key);
  },
  async setItem(key, value) {
    const oldCount = Number(await SecureStore.getItemAsync(key + ':parts') || 0);
    const chunks = String(value).match(new RegExp('.{1,' + CHUNK_SIZE + '}', 'g')) || [''];
    if (chunks.length > 20) throw new Error('Secure session payload is too large');
    await Promise.all(chunks.map((part, i) => SecureStore.setItemAsync(key + ':' + i, part)));
    await SecureStore.setItemAsync(key + ':parts', String(chunks.length));
    for (let i = chunks.length; i < oldCount; i++) {
      await SecureStore.deleteItemAsync(key + ':' + i);
    }
    await SecureStore.deleteItemAsync(key);
  },
  async removeItem(key) {
    const count = Number(await SecureStore.getItemAsync(key + ':parts') || 0);
    await Promise.all(
      Array.from({ length: Math.min(count, 20) }, (_, i) => SecureStore.deleteItemAsync(key + ':' + i))
    );
    await SecureStore.deleteItemAsync(key + ':parts');
    await SecureStore.deleteItemAsync(key);
  },
};

export const supabase = createClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, {
  auth: {
    storage: secureSessionStorage,
    autoRefreshToken: true,
    persistSession: true,
    detectSessionInUrl: false,
    flowType: 'pkce',
  },
});
