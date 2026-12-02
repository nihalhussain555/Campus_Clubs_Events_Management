import dotenv from 'dotenv';

dotenv.config();

const isProduction = process.env.NODE_ENV === 'production';

export const PORT = Number(process.env.PORT) || 5000;

export const MONGO_URI =
  process.env.MONGO_URI ||
  process.env.MONGODB_URI ||
  (isProduction ? null : 'mongodb://localhost:27017/club_events');

// A compiled-in fallback secret lets anyone forge tokens, so production must
// supply one. Development keeps a fixed value so local resets still work.
export const JWT_SECRET =
  process.env.JWT_SECRET ||
  (isProduction ? null : 'development_only_jwt_secret_do_not_use_in_prod');

export const JWT_EXPIRES_IN = process.env.JWT_EXPIRES_IN || '7d';

// Comma-separated so both Vercel preview and production can be allowed.
export const CORS_ORIGINS = (
  process.env.CLIENT_URL ||
  process.env.FRONTEND_URL ||
  process.env.CORS_ORIGINS ||
  'http://localhost:3000'
)
  .split(',')
  .map((origin) => origin.trim())
  .filter(Boolean);

export const GROQ_API_KEY = process.env.GROQ_API_KEY;
export const GROQ_MODEL = process.env.GROQ_MODEL || 'llama-3.3-70b-versatile';

// How far ahead of an event's start the attendees are warned. Clamped so a
// typo in the dashboard cannot make the sweep skip every event or notify for a
// whole term at once.
export const EVENT_REMINDER_MINUTES = Math.min(
  180,
  Math.max(1, Number(process.env.EVENT_REMINDER_MINUTES) || 30)
);

// How long an admin-issued temporary password stays usable. Clamped to 1-168
// hours so a typo cannot make credentials permanent or instantly expired.
export const TEMP_PASSWORD_TTL_HOURS = Math.min(
  168,
  Math.max(1, Number(process.env.TEMP_PASSWORD_TTL_HOURS) || 24)
);

// Lifetime of the restricted token handed out when mustChangePassword is true.
// It only unlocks the password-setup endpoint, so it is kept far shorter than
// the session token.
export const PASSWORD_SETUP_TOKEN_TTL =
  process.env.PASSWORD_SETUP_TOKEN_TTL || '15m';

// The two links handed out by the forgot-password flow (answer the question,
// then set a new password) each live for one sitting only. Separate from the
// setup token so a deployment can shorten recovery without touching the
// mandatory first-login path.
export const PASSWORD_RECOVERY_TOKEN_TTL =
  process.env.PASSWORD_RECOVERY_TOKEN_TTL || '15m';

// How many accounts one address may open per hour. A campus signs its students
// up from one shared address, so the default is deliberately loose and can be
// raised per deployment; the clamp only stops a typo from removing the limit
// altogether or locking the college out.
export const SIGNUP_RATE_LIMIT_PER_HOUR = Math.min(
  500,
  Math.max(5, Number(process.env.SIGNUP_RATE_LIMIT_PER_HOUR) || 60)
);

// Walking directions between campus buildings are proxied rather than called
// from the browser, so one key/quota is shared, the origin stays the API's own,
// and a routing outage degrades into the documented fallback instead of a CORS
// error in the console.
//
// The default is OpenStreetMap's public "routed-foot" instance, which loads a
// pedestrian graph and therefore returns real walking durations. It is rate
// limited and intended for light use. Self-host OSRM and point this at it for
// anything heavier.
//
// Keep the URL on a FOOT-profile server: the request path asks OSRM for the
// `foot` profile, but router.project-osrm.org answers that path from its
// driving graph, so a switch to it would label car journeys as walks.
export const OSRM_BASE_URL = (
  process.env.OSRM_BASE_URL || 'https://routing.openstreetmap.de/routed-foot'
).replace(/\/+$/, '');

// A hung third-party router must not hold an API worker open, so the proxy gives
// up and returns the straight-line fallback instead.
export const ROUTING_TIMEOUT_MS = Math.min(
  15000,
  Math.max(1000, Number(process.env.ROUTING_TIMEOUT_MS) || 6000)
);

// The map's opening view before any location exists to fit to. Deliberately
// unset by default: guessing centre coordinates for a campus the deployment owns
// would put a confident, wrong map in front of every student. Until an admin
// adds locations (or sets this), the page opens on a wide view and says so.
// Format: "lat,lng", e.g. "12.9716,77.5946".
const parseCenter = (value) => {
  if (typeof value !== 'string') return null;

  const [lat, lng] = value.split(',').map((part) => Number(part.trim()));

  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;
  if (lat === 0 && lng === 0) return null;
  if (lat < -90 || lat > 90 || lng < -180 || lng > 180) return null;

  return { lat, lng };
};

export const CAMPUS_MAP_CENTER = parseCenter(process.env.CAMPUS_MAP_CENTER);

export const CAMPUS_MAP_ZOOM = Math.min(
  19,
  Math.max(1, Number(process.env.CAMPUS_MAP_ZOOM) || 16)
);

export const assertProductionConfig = () => {
  if (!isProduction) return;

  const missing = [];
  if (!MONGO_URI) missing.push('MONGO_URI (or MONGODB_URI)');
  if (!JWT_SECRET) missing.push('JWT_SECRET');

  if (missing.length) {
    throw new Error(
      `Refusing to start in production. Missing: ${missing.join(', ')}`
    );
  }

  if (!CORS_ORIGINS.length) {
    console.warn(
      '[config] CLIENT_URL is not set - CORS will accept requests from any ' +
        'origin. Set CLIENT_URL to your Vercel domain to lock this down.'
    );
  }
};
