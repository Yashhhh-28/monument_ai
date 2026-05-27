// Supabase Edge Function: rebuild-leaderboard
// Deploy: supabase functions deploy rebuild-leaderboard
// Trigger: Supabase Cron — every day at midnight UTC
// cron: 0 0 * * *

import { serve } from 'https://deno.land/std@0.177.0/http/server.ts';
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

serve(async (_req: Request) => {
  const supabase = createClient(
    Deno.env.get('SUPABASE_URL') ?? '',
    Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? ''
  );

  // Refresh materialized leaderboard view
  const { error: leaderboardError } = await supabase.rpc('refresh_leaderboard');
  if (leaderboardError) {
    console.error('Failed to refresh leaderboard:', leaderboardError.message);
    return new Response(JSON.stringify({ error: leaderboardError.message }), { status: 500 });
  }

  // Reset streaks for users inactive > 24h
  const yesterday = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
  const { error: streakError } = await supabase
    .from('users')
    .update({ streak: 0 })
    .lt('last_active_at', yesterday)
    .gt('streak', 0);

  if (streakError) {
    console.error('Streak reset failed:', streakError.message);
  }

  console.log('Leaderboard rebuilt and streaks processed successfully');
  return new Response(JSON.stringify({ success: true, timestamp: new Date().toISOString() }), {
    headers: { 'Content-Type': 'application/json' },
  });
});
