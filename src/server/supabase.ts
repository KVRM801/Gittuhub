import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import {
  getSupabasePublishableKey,
  getSupabaseSecretKey,
  getSupabaseUrl,
  isSupabaseConfigured,
} from './env.js';

let adminClient: SupabaseClient | null = null;
let publicClient: SupabaseClient | null = null;

export function getSupabaseAdmin(): SupabaseClient | null {
  if (!isSupabaseConfigured()) return null;
  if (!adminClient) {
    adminClient = createClient(getSupabaseUrl(), getSupabaseSecretKey(), {
      auth: { autoRefreshToken: false, persistSession: false },
    });
  }
  return adminClient;
}

export function getSupabasePublic(): SupabaseClient | null {
  if (!isSupabaseConfigured()) return null;
  if (!publicClient) {
    publicClient = createClient(getSupabaseUrl(), getSupabasePublishableKey(), {
      auth: { autoRefreshToken: false, persistSession: false },
    });
  }
  return publicClient;
}

export async function verifySupabaseUserToken(accessToken: string) {
  const admin = getSupabaseAdmin();
  if (!admin || !accessToken) return null;
  try {
    const { data, error } = await admin.auth.getUser(accessToken);
    if (error || !data?.user) return null;
    return data.user;
  } catch {
    return null;
  }
}

export async function uploadBufferToSupabaseStorage(
  storagePath: string,
  buffer: Buffer,
  contentType: string
): Promise<boolean> {
  const admin = getSupabaseAdmin();
  if (!admin) return false;
  const { error } = await admin.storage
    .from('caseleaf-documents')
    .upload(storagePath, buffer, { contentType, upsert: true });
  return !error;
}

export async function createSupabaseSignedUrl(
  storagePath: string,
  expiresInSeconds = 300
): Promise<string | null> {
  const admin = getSupabaseAdmin();
  if (!admin) return null;
  const { data, error } = await admin.storage
    .from('caseleaf-documents')
    .createSignedUrl(storagePath, expiresInSeconds);
  if (error || !data?.signedUrl) return null;
  return data.signedUrl;
}

export async function deleteFromSupabaseStorage(storagePath: string): Promise<void> {
  const admin = getSupabaseAdmin();
  if (!admin) return;
  await admin.storage.from('caseleaf-documents').remove([storagePath]);
}
