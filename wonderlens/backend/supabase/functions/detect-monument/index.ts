// Supabase Edge Function: detect-monument
// Deploy: supabase functions deploy detect-monument

import { serve } from 'https://deno.land/std@0.177.0/http/server.ts';
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

const GEMINI_API_URL = 'https://generativelanguage.googleapis.com/v1beta/models/gemini-1.5-pro-vision:generateContent';

serve(async (req: Request) => {
  const corsHeaders = {
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  };

  if (req.method === 'OPTIONS') {
    return new Response(null, { headers: corsHeaders });
  }

  try {
    // Verify JWT
    const authHeader = req.headers.get('Authorization');
    if (!authHeader) {
      return new Response(JSON.stringify({ error: 'Unauthorized' }), {
        status: 401, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    const supabaseClient = createClient(
      Deno.env.get('SUPABASE_URL') ?? '',
      Deno.env.get('SUPABASE_ANON_KEY') ?? '',
      { global: { headers: { Authorization: authHeader } } }
    );

    const { data: { user }, error: authError } = await supabaseClient.auth.getUser();
    if (authError || !user) {
      return new Response(JSON.stringify({ error: 'Unauthorized' }), {
        status: 401, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    const { imageBase64 } = await req.json();
    if (!imageBase64) {
      return new Response(JSON.stringify({ error: 'imageBase64 is required' }), {
        status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    // Call Gemini Vision API
    const geminiRes = await fetch(`${GEMINI_API_URL}?key=${Deno.env.get('GEMINI_API_KEY')}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        contents: [{
          parts: [
            {
              text: `You are an expert monument and landmark identification AI. Analyze this image and identify the monument or architectural structure. Respond ONLY with valid JSON: { "name": string, "confidence": 0.0-1.0, "country": string, "city": string, "description": string, "historicalPeriod": string, "yearBuilt": number|null, "culturalSignificance": string, "architecturalStyle": string, "funFacts": string[], "isMonument": boolean }`,
            },
            { inline_data: { mime_type: 'image/jpeg', data: imageBase64 } },
          ],
        }],
        generationConfig: { temperature: 0.1, maxOutputTokens: 1024 },
      }),
    });

    const geminiData = await geminiRes.json();
    const text = geminiData?.candidates?.[0]?.content?.parts?.[0]?.text || '{}';

    let detection: any = {};
    try {
      detection = JSON.parse(text.replace(/```json\n?/g, '').replace(/```/g, '').trim());
    } catch {
      detection = { name: 'Unknown', confidence: 0.1, isMonument: false };
    }

    // Enrich with database match
    const supabaseAdmin = createClient(
      Deno.env.get('SUPABASE_URL') ?? '',
      Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? ''
    );

    let dbMonument = null;
    if (detection.name && detection.confidence > 0.4) {
      const { data } = await supabaseAdmin
        .from('monuments')
        .select('id, name, slug, country, city, xp_reward, thumbnail_url')
        .ilike('name', `%${detection.name.split(' ')[0]}%`)
        .eq('status', 'active')
        .limit(1)
        .single();
      dbMonument = data;
    }

    // Log analytics
    await supabaseAdmin.from('analytics_events').insert({
      user_id: user.id,
      monument_id: dbMonument?.id || null,
      event_type: 'monument_scan',
      metadata: { confidence: detection.confidence, detected_name: detection.name },
    });

    const tier =
      detection.confidence >= 0.75 ? 'confirmed' :
      detection.confidence >= 0.50 ? 'probable' : 'not_recognized';

    return new Response(JSON.stringify({
      success: true,
      data: {
        tier,
        inDatabase: !!dbMonument,
        monumentId: dbMonument?.id || null,
        ...detection,
        ...(dbMonument && {
          xpReward: dbMonument.xp_reward,
          thumbnailUrl: dbMonument.thumbnail_url,
        }),
      },
    }), { headers: { ...corsHeaders, 'Content-Type': 'application/json' } });

  } catch (err: any) {
    console.error('detect-monument error:', err.message);
    return new Response(JSON.stringify({ error: 'Internal server error' }), {
      status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }
});
