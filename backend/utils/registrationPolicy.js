// Mirrored by frontend/src/utils/registrationPolicy.js, following the same
// split as utils/passwordPolicy.js: the form warns with these rules so the
// message the student sees is the one the server will actually give.

// Register numbers in this college look like "FA22-BCS-1015". The set is kept
// wide because a hard pattern would reject whatever a given intake happens to
// use, while still refusing the punctuation that breaks a case-insensitive
// duplicate lookup.
const REGISTER_NUMBER_PATTERN = /^[A-Za-z0-9][A-Za-z0-9\-/._ ]{3,19}$/;

export const REGISTER_NUMBER_REQUIREMENT_TEXT =
  'Enter a register number of 4 to 20 characters, using letters, numbers, ' +
  'spaces or - / . _ (for example FA22-BCS-1015)';

export const normalizeRegisterNumber = (value) =>
  typeof value === 'string' ? value.trim().replace(/\s+/g, ' ') : '';

export const registerNumberFailure = (value) => {
  const normalized = normalizeRegisterNumber(value);

  if (!normalized) return 'Please enter your register number';
  if (!REGISTER_NUMBER_PATTERN.test(normalized)) {
    return REGISTER_NUMBER_REQUIREMENT_TEXT;
  }

  return null;
};

// Escapes a value before it is embedded in a RegExp, so a register number
// containing nothing but safe characters still cannot widen the match.
const escapeForRegex = (value) => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// Existing accounts were typed by hand and are not guaranteed to agree on case,
// so the duplicate check compares case-insensitively instead of assuming the
// stored value was normalised. Returns a whole query clause, keyed on the field,
// so callers can spread it alongside an `_id` exclusion.
export const registerNumberFilter = (value) => ({
  studentId: {
    $regex: `^${escapeForRegex(normalizeRegisterNumber(value))}$`,
    $options: 'i'
  }
});

// International by design: the platform has students on more than one country's
// numbers, and the only guarantee worth enforcing is that what remains after the
// formatting characters are stripped is a plausible digit count.
const MAX_PHONE_DIGITS = 15;
const MIN_PHONE_DIGITS = 10;

export const PHONE_REQUIREMENT_TEXT =
  `Enter a phone number of ${MIN_PHONE_DIGITS} to ${MAX_PHONE_DIGITS} digits, ` +
  'with an optional country code (for example +92 300 1234567)';

export const normalizePhone = (value) => {
  if (typeof value !== 'string') return '';

  const stripped = value.replace(/[^\d+]/g, '');

  // A plus is a country-code marker, so it only means anything leading the
  // number; dropped from anywhere else rather than counted as a digit.
  return stripped.includes('+')
    ? `+${stripped.replace(/\+/g, '')}`
    : stripped;
};

export const phoneFailure = (value) => {
  const normalized = normalizePhone(value);

  if (!normalized) return 'Please enter your phone number';

  // normalizePhone leaves either digits or a plus followed by digits, so the
  // digit count is the whole of what is left to check.
  const digits = normalized.replace(/\D/g, '');

  if (digits.length < MIN_PHONE_DIGITS || digits.length > MAX_PHONE_DIGITS) {
    return PHONE_REQUIREMENT_TEXT;
  }

  return null;
};

// Profile pictures are stored inline on the user document, so they are capped
// well below the request body limit instead of letting a client fill the
// database. Kept here because registration and profile editing must agree.
//
// Returns { message, status } or null. The two failures are different kinds of
// problem: a wrong format is the caller's mistake to correct, while an image
// over the cap is a payload the server will not accept at all, so the status
// code has to distinguish them.
const MAX_INLINE_IMAGE_CHARS = 1_000_000;

export const profilePicFailure = (value) => {
  if (value === undefined || value === null || value === '') return null;

  if (typeof value !== 'string') {
    return {
      message: 'Profile picture must be a PNG, JPG or WEBP image',
      status: 400
    };
  }

  const isInlineImage = /^data:image\/(png|jpe?g|webp);base64,/i.test(value);
  const isRemoteImage = /^https?:\/\/\S+$/i.test(value);

  if (!isInlineImage && !isRemoteImage) {
    return {
      message: 'Profile picture must be a PNG, JPG or WEBP image',
      status: 400
    };
  }

  if (isInlineImage && value.length > MAX_INLINE_IMAGE_CHARS) {
    return {
      message: 'Profile picture is too large. Please choose a smaller image.',
      status: 413
    };
  }

  return null;
};

export const TERMS_REQUIREMENT_TEXT =
  'Please accept the terms and privacy notice to create your account';

// College addresses are not restricted to one domain - the platform already has
// accounts on several - so only the shape is checked, matching the pattern on
// the schema. Validating it here too is what lets the reply name the field.
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export const emailFailure = (value) => {
  if (typeof value !== 'string' || !value.trim()) {
    return 'Please enter your college email address';
  }

  if (!EMAIL_PATTERN.test(value.trim())) {
    return 'Please enter a valid email address';
  }

  return null;
};

export const nameFailure = (value) =>
  typeof value === 'string' && value.trim()
    ? null
    : 'Please enter your full name';
