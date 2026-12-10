import { config } from '../config/env.js';

/**
 * Optional Routing API integration for ETA refinement.
 * Expects OSRM-compatible endpoint when ROUTING_API_URL is configured
 * (e.g., https://router.project-osrm.org/route/v1/driving).
 * Returns null gracefully when unconfigured or unreachable so Haversine fallback is used.
 */
export async function fetchRouteEtaMinutes(fromCoords, toCoords) {
  if (!config.routingApiUrl) {
    return null;
  }

  const [fromLng, fromLat] = fromCoords;
  const [toLng, toLat] = toCoords;
  const base = config.routingApiUrl.replace(/\/+$/, '');
  const url = `${base}/${fromLng},${fromLat};${toLng},${toLat}?overview=false`;

  try {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 3000);
    const res = await fetch(url, { signal: controller.signal });
    clearTimeout(timeout);

    if (!res.ok) return null;
    const data = await res.json();
    const durationSec = data?.routes?.[0]?.duration;
    if (!Number.isFinite(durationSec)) return null;
    return Math.max(1, Math.round(durationSec / 60));
  } catch {
    return null;
  }
}
