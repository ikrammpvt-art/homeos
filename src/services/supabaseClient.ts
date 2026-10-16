import { createClient, SupabaseClient } from '@supabase/supabase-js';

const url = (import.meta.env.VITE_SUPABASE_URL as string | undefined) || '';
const publishableKey = (import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY as string | undefined) || '';

export const isSupabaseConfigured = url.startsWith('https://') && publishableKey.length > 0;

// Publishable key only. The secret key never reaches the browser.
export const supabase: SupabaseClient | null = isSupabaseConfigured
  ? createClient(url, publishableKey, {
      auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true },
    })
  : null;

// Latest access token and clinic, kept here so plain (non-React) service code can read them.
let accessToken = '';
let activeClinicCode = '';

let activeUserName = '';
export const getActiveUserName = () => activeUserName;
export const setActiveUserName = (name: string) => {
  activeUserName = name;
};

let platformAdmin = false;
export const getIsPlatformAdmin = () => platformAdmin;
export const setIsPlatformAdmin = (value: boolean) => {
  platformAdmin = value;
};

export const getAccessToken = () => accessToken;
export const getActiveClinicCode = () => activeClinicCode;
export const setActiveClinicCode = (code: string) => {
  activeClinicCode = code;
};

supabase?.auth.onAuthStateChange((_event, session) => {
  accessToken = session?.access_token || '';
  if (!session) {
    activeClinicCode = '';
    platformAdmin = false;
  }
});
supabase?.auth.getSession().then(({ data }) => {
  if (!accessToken) accessToken = data.session?.access_token || '';
});
