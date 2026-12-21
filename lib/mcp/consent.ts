import type { createClient } from '@/lib/supabase/server';
import { connectorOf, isClaudeCallback, type Connector } from './config';

type SB = Awaited<ReturnType<typeof createClient>>;
export type ConsentRequest =
  | { kind: 'ask'; clientName: string; connector: Connector }
  | { kind: 'redirect'; url: string } // sudah pernah disetujui
  | { kind: 'invalid' };

/** Baca permintaan persetujuan; client tak dikenal atau alamat balik selain Claude = tidak sah. */
export async function readConsent(supabase: SB, userId: string, authorizationId: string): Promise<ConsentRequest> {
  const { data, error } = await supabase.auth.oauth.getAuthorizationDetails(authorizationId);
  if (error || !data) return { kind: 'invalid' };
  if (!('authorization_id' in data)) {
    return isClaudeCallback(data.redirect_url) ? { kind: 'redirect', url: data.redirect_url } : { kind: 'invalid' };
  }
  const connector = connectorOf(data.client.id);
  if (data.user.id !== userId || !connector || !isClaudeCallback(data.redirect_uri)) return { kind: 'invalid' };
  return { kind: 'ask', clientName: data.client.name, connector };
}
