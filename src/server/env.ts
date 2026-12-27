import dotenv from 'dotenv';

dotenv.config();

export function getSupabaseUrl(): string {
  return (process.env.NEXT_PUBLIC_SUPABASE_URL || '').trim();
}

export function getSupabasePublishableKey(): string {
  return (process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY || '').trim();
}

export function getSupabaseSecretKey(): string {
  return (process.env.SUPABASE_SECRET_KEY || '').trim();
}

export function getGeminiApiKey(): string {
  return (process.env.GEMINI_API_KEY || '').trim();
}

export function isSupabaseConfigured(): boolean {
  const url = getSupabaseUrl();
  const pub = getSupabasePublishableKey();
  const secret = getSupabaseSecretKey();
  return Boolean(
    url &&
      pub &&
      secret &&
      url.startsWith('https://') &&
      !url.includes('MY_') &&
      !secret.includes('MY_')
  );
}

export function isGeminiConfigured(): boolean {
  const key = getGeminiApiKey();
  return Boolean(key && !key.includes('MY_GEMINI_API_KEY') && key.length > 10);
}

export function getSiteUrl(fallbackHost?: string): string {
  const envUrl = (process.env.APP_URL || process.env.NEXT_PUBLIC_SITE_URL || '').trim();
  if (envUrl && /^https?:\/\//i.test(envUrl) && !envUrl.includes('MY_APP_URL')) {
    return envUrl.replace(/\/+$/, '');
  }
  if (fallbackHost) {
    const proto = fallbackHost.includes('localhost') || fallbackHost.startsWith('127.') ? 'http' : 'https';
    return `${proto}://${fallbackHost}`;
  }
  return 'http://localhost:3000';
}
