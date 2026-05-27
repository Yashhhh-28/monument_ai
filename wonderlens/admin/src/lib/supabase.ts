import { createBrowserClient } from '@supabase/ssr';

const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL!;
const supabaseAnonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!;

/**
 * Browser Supabase client — use in Client Components
 */
export const createClient = () =>
  createBrowserClient(supabaseUrl, supabaseAnonKey);

// Singleton for client-side use
let _client: ReturnType<typeof createClient> | null = null;
export const supabase = () => {
  if (!_client) _client = createClient();
  return _client;
};

export default supabase;
