// The server owns the location category list for the same reason it owns the
// security questions and the external-event sources: a client that offers a
// value the write path will reject is a client that has already lost the user's
// work. /api/campus/meta publishes these entries and the admin form builds its
// dropdown from the reply.
//
// The ids are stable strings because they are stored on documents; the labels
// are presentation and may be reworded without a migration. Marker colours and
// icons live in the frontend, keyed by these ids.
export const LOCATION_CATEGORIES = [
  { id: 'academic_building', label: 'Academic Building' },
  { id: 'department', label: 'Department' },
  { id: 'library', label: 'Library' },
  { id: 'cafeteria', label: 'Cafeteria / Canteen' },
  { id: 'auditorium', label: 'Auditorium' },
  { id: 'seminar_hall', label: 'Seminar Hall' },
  { id: 'laboratory', label: 'Laboratory' },
  { id: 'sports_ground', label: 'Sports Ground' },
  { id: 'club_space', label: 'Club Activity Space' },
  { id: 'parking', label: 'Parking' },
  { id: 'hostel', label: 'Hostel' },
  { id: 'facility', label: 'Other Facility' }
];

export const LOCATION_CATEGORY_IDS = LOCATION_CATEGORIES.map((c) => c.id);

export const CATEGORY_REQUIREMENT_TEXT =
  'Choose one of the location categories offered in the form';

const NAME_MIN = 2;
const NAME_MAX = 120;
const DESC_MAX = 1000;
const CODE_MAX = 40;
const FACILITY_MAX = 24;
const FACILITY_LENGTH = 60;

export const LOCATION_NAME_REQUIREMENT_TEXT =
  `Enter a location name of ${NAME_MIN} to ${NAME_MAX} characters`;

// Published by /api/campus/meta so the admin form can enforce the same bounds
// the write path will, instead of rejecting the user after they press save.
export const LOCATION_LIMITS = Object.freeze({
  nameMin: NAME_MIN,
  nameMax: NAME_MAX,
  descriptionMax: DESC_MAX,
  codeMax: CODE_MAX,
  facilityCountMax: FACILITY_MAX,
  facilityLengthMax: FACILITY_LENGTH
});

export const nameFailure = (value) => {
  if (typeof value !== 'string' || !value.trim()) {
    return 'Please enter the location name';
  }

  const trimmed = value.trim();

  if (trimmed.length < NAME_MIN || trimmed.length > NAME_MAX) {
    return LOCATION_NAME_REQUIREMENT_TEXT;
  }

  return null;
};

// Internal runs of spaces are collapsed for the same reason the register number
// normaliser does it: "central  LIBRARY" and "Central Library" are one building,
// and a name stored with a stray double space would never be found again by the
// venue-text match.
export const normalizeName = (value) =>
  typeof value === 'string'
    ? value.trim().replace(/\s+/g, ' ').slice(0, NAME_MAX)
    : '';

// The key an event's free-text venue is compared against a location's name or
// code. Shared by the index builder and every lookup so the two cannot drift:
// the whole match is worthless if one side collapses spaces and the other does
// not.
export const venueMatchKey = (value) =>
  typeof value === 'string' ? value.trim().replace(/\s+/g, ' ').toLowerCase() : '';

// Escapes a value before it is embedded in a RegExp, so a name full of regex
// metacharacters cannot widen the match. Same reasoning as
// utils/registrationPolicy.js's registerNumberFilter: the whole point is a
// case-insensitive lookup, which a plain equality query cannot express.
const escapeForRegex = (value) => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// Returns a whole query clause so callers can spread an `_id` exclusion
// alongside it when checking a rename.
export const nameFilter = (value) => ({
  name: {
    $regex: `^${escapeForRegex(normalizeName(value))}$`,
    $options: 'i'
  }
});

export const descriptionFailure = (value) => {
  if (value === undefined || value === null || value === '') return null;
  if (typeof value !== 'string') return 'Description must be text';
  if (value.trim().length > DESC_MAX) {
    return `Description must be ${DESC_MAX} characters or fewer`;
  }

  return null;
};

export const normalizeDescription = (value) =>
  typeof value === 'string' ? value.trim().slice(0, DESC_MAX) : '';

// A short code such as "BLK-A" or "LIB-201". Genuinely optional, so an absent
// value is never an error, but a present one must stay printable and short:
// it is rendered inside a marker tooltip.
export const codeFailure = (value) => {
  if (value === undefined || value === null || value === '') return null;
  if (typeof value !== 'string' || value.trim().length > CODE_MAX) {
    return `Building code must be ${CODE_MAX} characters or fewer`;
  }
  if (!/^[\w .\-/()#]+$/.test(value.trim())) {
    return 'Building code may contain letters, numbers and . - / ( ) #';
  }

  return null;
};

export const normalizeCode = (value) =>
  typeof value === 'string' ? value.trim().slice(0, CODE_MAX) : '';

export const categoryFailure = (value) => {
  if (typeof value !== 'string' || !LOCATION_CATEGORY_IDS.includes(value)) {
    return CATEGORY_REQUIREMENT_TEXT;
  }

  return null;
};

// Facilities arrive as a list of short free-text labels. Accepting an array or
// a comma-separated string keeps the admin form simple, and both are reduced to
// the same normalised list so duplicates cannot be stored either.
export const facilitiesFailure = (value) => {
  if (value === undefined || value === null || value === '') return null;

  const items = Array.isArray(value)
    ? value
    : typeof value === 'string'
      ? value.split(',')
      : null;

  if (!items) return 'Facilities must be a list of short labels';

  if (items.some((item) => typeof item !== 'string')) {
    return 'Facilities must be a list of short labels';
  }

  if (items.some((item) => item.trim().length > FACILITY_LENGTH)) {
    return `Each facility must be ${FACILITY_LENGTH} characters or fewer`;
  }

  if (normalizeFacilities(value).length > FACILITY_MAX) {
    return `Please list at most ${FACILITY_MAX} facilities`;
  }

  return null;
};

export const normalizeFacilities = (value) => {
  const list = Array.isArray(value)
    ? value
    : typeof value === 'string'
      ? value.split(',')
      : [];

  const seen = new Set();
  const labels = [];

  list
    .filter((item) => typeof item === 'string')
    .forEach((item) => {
      const label = item.trim().replace(/\s+/g, ' ').slice(0, FACILITY_LENGTH);

      // Compared without case so "Wi-Fi" and "wi-fi" are one entry; the first
      // spelling is the one kept, since that is what the admin typed.
      const key = label.toLowerCase();

      if (!label || seen.has(key)) return;

      seen.add(key);
      labels.push(label);
    });

  return labels.slice(0, FACILITY_MAX);
};

// Coordinates are the one field a mistake on cannot be recovered from later: a
// location 400 km from campus renders as a marker nobody can find by panning.
// Latitude and longitude are therefore validated as finite numbers inside their
// legal ranges.
//
// Both exactly zero is rejected as well. That pair is the ocean off Ghana, no
// campus is there, and it is what a numeric field looks like when nobody
// touched it - so refusing it turns a silent data bug into a form error.
const COORD_DECIMALS = 7;

export const COORDINATE_REQUIREMENT_TEXT =
  'Enter a latitude between -90 and 90 and a longitude between -180 and 180. ' +
  'Clicking the map while the form is open sets both for you.';

const parseCoordinate = (value) => {
  // Rejecting a non-number input outright matters: Number('') is 0 and
  // Number(null) is 0, so a blank field would otherwise land in the Gulf of
  // Guinea instead of failing validation.
  if (typeof value === 'string' && !value.trim()) return null;
  if (value === null || value === undefined || typeof value === 'boolean') {
    return null;
  }

  const num = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(num)) return null;

  return num;
};

export const coordinateFailure = (latitude, longitude) => {
  const lat = parseCoordinate(latitude);
  const lng = parseCoordinate(longitude);

  if (lat === null || lng === null) return COORDINATE_REQUIREMENT_TEXT;
  if (lat < -90 || lat > 90 || lng < -180 || lng > 180) {
    return COORDINATE_REQUIREMENT_TEXT;
  }
  if (lat === 0 && lng === 0) return COORDINATE_REQUIREMENT_TEXT;

  return null;
};

// Seven decimal places is about a centimetre at the equator, which is far
// finer than any campus survey needs, and it keeps a hand-pasted value from
// storing twelve digits of float noise.
const roundCoord = (value) => Number(value.toFixed(COORD_DECIMALS));

export const normalizeCoordinates = (latitude, longitude) => ({
  latitude: roundCoord(parseCoordinate(latitude) ?? 0),
  longitude: roundCoord(parseCoordinate(longitude) ?? 0)
});

// Location photos are stored inline on the document like profile pictures, so
// they are capped below the 1 MB request-body limit rather than letting an
// admin fill the database with one upload. Mirrors utils/registrationPolicy.js.
const MAX_INLINE_IMAGE_CHARS = 1_000_000;

export const imageFailure = (value) => {
  if (value === undefined || value === null || value === '') return null;

  if (typeof value !== 'string') {
    return { message: 'Image must be a PNG, JPG or WEBP file', status: 400 };
  }

  const isInline = /^data:image\/(png|jpe?g|webp);base64,/i.test(value);
  const isRemote = /^https?:\/\/\S+$/i.test(value);

  if (!isInline && !isRemote) {
    return { message: 'Image must be a PNG, JPG or WEBP file', status: 400 };
  }

  if (isInline && value.length > MAX_INLINE_IMAGE_CHARS) {
    return {
      message: 'Image is too large. Please choose a smaller image.',
      status: 413
    };
  }

  return null;
};

export const normalizeImage = (value) =>
  typeof value === 'string' ? value.trim() : '';
