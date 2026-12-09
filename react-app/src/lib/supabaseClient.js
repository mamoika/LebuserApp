import { createClient } from '@supabase/supabase-js';

const supabaseUrl = import.meta.env.VITE_SUPABASE_URL;
const supabaseKey = import.meta.env.VITE_SUPABASE_ANON_KEY;

if (!supabaseUrl || !supabaseKey) {
  throw new Error('Missing VITE_SUPABASE_URL or VITE_SUPABASE_ANON_KEY');
}

// Let PostgREST retry safe HTTP methods. A POST may have committed before the
// connection dropped, so repeating it can write the same operation twice.
export const supabase = createClient(supabaseUrl, supabaseKey);
