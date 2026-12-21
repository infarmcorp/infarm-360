import type { createClient } from '@/lib/supabase/server';
import { isClaudeCallback, mcpClientIds } from './config';

type SB = Awaited<ReturnType<typeof createClient>>;
export type ConsentRequest =
  | { kind: 'ask'; clientName: string }
  | { kind: 'redirect'; url: string } // sudah pernah disetujui
  | { kind: 'invalid' };

/** Baca permintaan persetujuan; client tak dikenal atau alamat balik selain Claude = tidak sah. */
export async function readConsent(supabase: SB, userId: string, authorizationId: string): Promise<ConsentRequest> {
  const { data, error } = await supabase.auth.oauth.getAuthorizationDetails(authorizationId);
  if (error || !data) return { kind: 'invalid' };
  if (!('authorization_id' in data)) {
    return isClaudeCallback(data.redirect_url) ? { kind: 'redirect', url: data.redirect_url } : { kind: 'invalid' };
  }
  if (data.user.id !== userId || !mcpClientIds().includes(data.client.id) || !isClaudeCallback(data.redirect_uri)) return { kind: 'invalid' };
  return { kind: 'ask', clientName: data.client.name };
}
