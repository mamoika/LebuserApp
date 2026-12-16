import { supabase } from './supabaseClient';
import { throwRpcError } from './rpcError';

export async function getHistoryEntries(sessionToken, { limit = 1500 } = {}) {
  const args = {
    p_session_token: sessionToken,
    p_limit: limit,
  };
  let result = await supabase.rpc('get_history_entries_with_trolleys', args);
  if (result.error?.code === 'PGRST202') {
    result = await supabase.rpc('get_history_entries', args);
  }
  if (result.error) throwRpcError(result.error, 'get_history_entries failed');
  if (result.data?.error) throw new Error(result.data.error);
  return result.data?.entries || [];
}
