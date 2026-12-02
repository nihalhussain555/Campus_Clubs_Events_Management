import { OSRM_BASE_URL, ROUTING_TIMEOUT_MS } from '../config/env.js';

// Directions between two campus points, obtained from a real routing engine.
//
// This module exists because the alternative - drawing a line between two
// markers and calling it a walk - is a fabrication. A straight line crosses
// buildings, walls and ponds; an OSRM response is the route a person would
// actually take on the pedestrian graph. So when routing is unavailable the
// service says so and hands back the geometric truth, clearly labelled, plus
// links to a real map app. It never returns an invented distance or time as if
// it were a route.

const EARTH_RADIUS_M = 6371000;
const toRadians = (deg) => (deg * Math.PI) / 180;

// Great-circle distance in metres. Deterministic and derived from the two
// coordinates, so it is a fact about them rather than a guess.
export const straightLineMeters = (from, to) => {
  const dLat = toRadians(to.latitude - from.latitude);
  const dLng = toRadians(to.longitude - from.longitude);

  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRadians(from.latitude)) *
      Math.cos(toRadians(to.latitude)) *
      Math.sin(dLng / 2) ** 2;

  return Math.round(
    2 * EARTH_RADIUS_M * Math.asin(Math.min(1, Math.sqrt(a)))
  );
};

// A typical adult walking pace. Used only to label an estimate, and only ever
// applied to a distance that was itself measured (never to a route we do not
// have).
export const WALKING_KMH = 4.8;

export const walkingMinutes = (meters) =>
  Math.max(1, Math.round((meters / 1000 / WALKING_KMH) * 60));

// Routing is disabled by pointing OSRM_BASE_URL at anything that is not an
// https URL - the literal `none` is documented for that purpose. A deployment
// with no outbound calls then degrades to the fallback instead of failing.
export const routingAvailable = () =>
  /^https:\/\/[^\s]+$/i.test(OSRM_BASE_URL);

const providerLabel = () => {
  try {
    return new URL(OSRM_BASE_URL).hostname;
  } catch {
    return 'routing service';
  }
};

// OSRM wants "lon,lat" pairs, origin first.
//
// `overview=simplified` returns a display-ready polyline - 16 points for a 1 km
// route, where the full geometry runs to hundreds - and steps stay off because
// the map draws the line rather than narrating turns.
const buildUrl = (from, to) =>
  `${OSRM_BASE_URL}/route/v1/foot/` +
  `${from.longitude.toFixed(6)},${from.latitude.toFixed(6)};` +
  `${to.longitude.toFixed(6)},${to.latitude.toFixed(6)}` +
  '?overview=simplified&geometries=geojson&steps=false';

// Leaflet wants [lat, lng]; GeoJSON gives [lng, lat]. Swapping here keeps the
// frontend from having to know about that.
const toLatLngPairs = (coordinates) =>
  coordinates.map(([lng, lat]) => [
    Number(lat.toFixed(5)),
    Number(lng.toFixed(5))
  ]);

export const fetchWalkingRoute = async (from, to) => {
  if (!routingAvailable()) {
    return { ok: false, reason: 'disabled' };
  }

  const url = buildUrl(from, to);

  try {
    const response = await fetch(url, {
      signal: AbortSignal.timeout(ROUTING_TIMEOUT_MS),
      headers: { Accept: 'application/json' },
    });

    if (!response.ok) {
      // OSRM answers a bad request with a vague "Query string malformed", so the
      // upstream message is logged once per failure. Without it a deployment that
      // set OSRM_BASE_URL to a driving-only or typo'd server sees only a silent
      // straight-line fallback in the UI and no clue why.
      const detail = await response.text().catch(() => '');

      console.warn(
        `[routing] ${response.status} from ${providerLabel()}: ${detail.slice(0, 200)}`
      );

      return { ok: false, reason: 'http', status: response.status };
    }

    const payload = await response.json();

    if (payload?.code !== 'Ok' || !payload?.routes?.length) {
      return {
        ok: false,
        reason: 'unroutable',
        detail: payload?.code || 'no route'
      };
    }

    const [route] = payload.routes;

    if (!Number.isFinite(route.distance) || !Number.isFinite(route.duration)) {
      return { ok: false, reason: 'malformed' };
    }

    return {
      ok: true,
      provider: providerLabel(),
      distanceMeters: Math.round(route.distance),
      durationSeconds: Math.round(route.duration),
      geometry: toLatLngPairs(route.geometry?.coordinates ?? [])
    };
  } catch (error) {
    // A timeout surfaces as an AbortError, a DNS failure as a TypeError. Both
    // mean "no route right now", which the caller renders as the fallback.
    return {
      ok: false,
      reason: error?.name === 'TimeoutError' ? 'timeout' : 'unreachable',
      detail: error?.message
    };
  }
};

// Deep-link out to a real navigation app. Coordinates are numbers by the time
// they get here, so no escaping is needed, and the walking-mode parameter makes
// the hand-off match what the map just showed.
export const externalDirections = (from, to) => ({
  google:
    `https://www.google.com/maps/dir/?api=1` +
    `&origin=${from.latitude},${from.longitude}` +
    `&destination=${to.latitude},${to.longitude}` +
    '&travelmode=walking',
  osm:
    `https://www.openstreetmap.org/directions?engine=fossgis_osrm_foot` +
    `&route=${from.latitude}%2C${from.longitude}%3B${to.latitude}%2C${to.longitude}`,
  apple:
    `https://maps.apple.com/?daddr=${to.latitude},${to.longitude}` +
    `&saddr=${from.latitude},${from.longitude}&dirflg=w`
});
