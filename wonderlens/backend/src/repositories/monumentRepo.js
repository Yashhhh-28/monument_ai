const { supabaseAdmin } = require('../config/supabase');
const NodeCache = require('node-cache');
const logger = require('../config/logger');

const cache = new NodeCache({ stdTTL: 3600, checkperiod: 300 });

/**
 * Monument Repository — all monument data access via Supabase PostgreSQL.
 * Uses the admin client internally; RLS is enforced at the route level
 * when user-scoped client is required.
 */
class MonumentRepository {

  /**
   * Find a monument by its UUID
   */
  async findById(id) {
    const cacheKey = `monument:${id}`;
    const cached = cache.get(cacheKey);
    if (cached) return cached;

    const { data, error } = await supabaseAdmin
      .from('monuments')
      .select(`
        *,
        monument_assets (id, asset_type, language, public_url, file_size, duration_secs),
        monument_hotspots (id, label, description, position_x, position_y, position_z, display_order),
        offline_packs (id, version, total_size_bytes, download_url)
      `)
      .eq('id', id)
      .eq('status', 'active')
      .single();

    if (error) {
      logger.error('findById error:', error);
      return null;
    }

    cache.set(cacheKey, data);
    return data;
  }

  /**
   * Full-text search on monument name + tags using pg_trgm
   */
  async search(query, limit = 10) {
    const { data, error } = await supabaseAdmin
      .from('monuments')
      .select('id, name, slug, country, city, thumbnail_url, xp_reward, scan_count, status')
      .eq('status', 'active')
      .or(`name.ilike.%${query}%, city.ilike.%${query}%, country.ilike.%${query}%`)
      .order('scan_count', { ascending: false })
      .limit(limit);

    if (error) { logger.error('search error:', error); return []; }
    return data || [];
  }

  /**
   * Find monuments within a radius using bounding-box approximation
   */
  async findNearby(lat, lng, radiusKm = 50) {
    const latDelta = radiusKm / 111.0;
    const lngDelta = radiusKm / (111.0 * Math.cos(lat * Math.PI / 180));

    const { data, error } = await supabaseAdmin
      .from('monuments')
      .select('id, name, slug, country, city, latitude, longitude, thumbnail_url, xp_reward, scan_count')
      .eq('status', 'active')
      .gte('latitude', lat - latDelta)
      .lte('latitude', lat + latDelta)
      .gte('longitude', lng - lngDelta)
      .lte('longitude', lng + lngDelta)
      .not('latitude', 'is', null);

    if (error) { logger.error('findNearby error:', error); return []; }

    // Calculate exact distance and sort
    const R = 6371;
    return (data || [])
      .map(m => ({
        ...m,
        distance: R * 2 * Math.atan2(
          Math.sqrt(
            Math.sin((m.latitude - lat) * Math.PI / 180 / 2) ** 2 +
            Math.cos(lat * Math.PI / 180) * Math.cos(m.latitude * Math.PI / 180) *
            Math.sin((m.longitude - lng) * Math.PI / 180 / 2) ** 2
          ),
          Math.sqrt(1 - (
            Math.sin((m.latitude - lat) * Math.PI / 180 / 2) ** 2 +
            Math.cos(lat * Math.PI / 180) * Math.cos(m.latitude * Math.PI / 180) *
            Math.sin((m.longitude - lng) * Math.PI / 180 / 2) ** 2
          ))
        ),
      }))
      .filter(m => m.distance <= radiusKm)
      .sort((a, b) => a.distance - b.distance);
  }

  /**
   * All active monuments for map view (lightweight select)
   */
  async findAllForMap() {
    const cacheKey = 'monuments:map';
    const cached = cache.get(cacheKey);
    if (cached) return cached;

    const { data, error } = await supabaseAdmin
      .from('monuments')
      .select('id, name, slug, country, city, latitude, longitude, thumbnail_url, xp_reward, is_offline_available')
      .eq('status', 'active')
      .not('latitude', 'is', null)
      .order('scan_count', { ascending: false });

    if (error) { logger.error('findAllForMap error:', error); return []; }
    cache.set(cacheKey, data, 1800);
    return data || [];
  }

  /**
   * Create a new monument (admin only)
   */
  async create(data) {
    const { data: monument, error } = await supabaseAdmin
      .from('monuments')
      .insert(data)
      .select()
      .single();

    if (error) throw new Error(`Monument creation failed: ${error.message}`);
    cache.del('monuments:map');
    return monument;
  }

  /**
   * Update monument fields (admin only)
   */
  async update(id, updates) {
    const { data, error } = await supabaseAdmin
      .from('monuments')
      .update({ ...updates, updated_at: new Date().toISOString() })
      .eq('id', id)
      .select()
      .single();

    if (error) throw new Error(`Monument update failed: ${error.message}`);
    cache.del(`monument:${id}`);
    cache.del('monuments:map');
    return data;
  }

  /**
   * Atomically increment scan count
   */
  async incrementScanCount(id) {
    await supabaseAdmin.rpc('increment_scan_count', { monument_id: id });
  }

  /**
   * Admin: list all monuments with all statuses
   */
  async adminList({ page = 1, limit = 50, status = null, search = null } = {}) {
    let query = supabaseAdmin
      .from('monuments')
      .select('*, monument_assets(asset_type, language), offline_packs(id)', { count: 'exact' })
      .order('created_at', { ascending: false })
      .range((page - 1) * limit, page * limit - 1);

    if (status) query = query.eq('status', status);
    if (search) query = query.ilike('name', `%${search}%`);

    const { data, error, count } = await query;
    if (error) throw new Error(error.message);
    return { data: data || [], total: count || 0 };
  }
}

module.exports = new MonumentRepository();
