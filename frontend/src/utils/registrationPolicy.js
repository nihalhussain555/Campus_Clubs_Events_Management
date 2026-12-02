// Mirrors backend/utils/registrationPolicy.js so the wizard's field-level
// messages are the ones the server will give. See that file for the reasoning
// behind each rule.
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

const MAX_PHONE_DIGITS = 15;
const MIN_PHONE_DIGITS = 10;

export const PHONE_REQUIREMENT_TEXT =
  `Enter a phone number of ${MIN_PHONE_DIGITS} to ${MAX_PHONE_DIGITS} digits, ` +
  'with an optional country code (for example +92 300 1234567)';

export const normalizePhone = (value) => {
  if (typeof value !== 'string') return '';

  const stripped = value.replace(/[^\d+]/g, '');

  return stripped.includes('+')
    ? `+${stripped.replace(/\+/g, '')}`
    : stripped;
};

export const phoneFailure = (value) => {
  const normalized = normalizePhone(value);

  if (!normalized) return 'Please enter your phone number';

  const digits = normalized.replace(/\D/g, '');

  if (digits.length < MIN_PHONE_DIGITS || digits.length > MAX_PHONE_DIGITS) {
    return PHONE_REQUIREMENT_TEXT;
  }

  return null;
};

const MAX_INLINE_IMAGE_CHARS = 1_000_000;

// Same { message, status } shape as the server, so a form can mark the field
// with exactly the wording the API would answer with.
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

// Mirrors utils/securityQuestions.js on the server. The answer is only ever
// sent for hashing, so the form needs the length rules and nothing else.
export const SECURITY_ANSWER_MIN_LENGTH = 3;
export const SECURITY_ANSWER_MAX_BYTES = 72;

export const normalizeSecurityAnswer = (value) =>
  typeof value === 'string'
    ? value.trim().toLowerCase().replace(/\s+/g, ' ')
    : '';

export const securityAnswerFailure = (value) => {
  const answer = normalizeSecurityAnswer(value);

  if (answer.length < SECURITY_ANSWER_MIN_LENGTH) {
    return `The security answer must be at least ${SECURITY_ANSWER_MIN_LENGTH} characters`;
  }

  // bcrypt reads the first 72 bytes and ignores the rest, so a longer answer
  // would quietly match a shorter one.
  const bytes =
    typeof TextEncoder === 'function'
      ? new TextEncoder().encode(answer).length
      : answer.length;

  if (bytes > SECURITY_ANSWER_MAX_BYTES) {
    return 'The security answer must be 72 bytes or fewer';
  }

  return null;
};

// College addresses are not restricted to one domain - the platform already has
// accounts on several - so only the shape is checked, as everywhere else that
// validates an address here.
export const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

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

export const ACADEMIC_FIELDS = [
  {
    name: 'studentId',
    label: 'Register number / Student ID',
    placeholder: 'e.g. FA22-BCS-1015',
    required: true,
    autoComplete: 'username',
    hint: 'This identifies you on the leaderboard and at event check-in.'
  },
  {
    name: 'department',
    label: 'Department',
    placeholder: 'e.g. Computer Science',
    required: true
  },
  {
    name: 'course',
    label: 'Degree / Course',
    placeholder: 'e.g. BS Software Engineering',
    required: true
  },
  {
    name: 'year',
    label: 'Current academic year',
    placeholder: 'e.g. 3rd Year',
    required: true
  },
  {
    name: 'section',
    label: 'Section',
    placeholder: 'e.g. B',
    required: false,
    hint: 'Leave blank if your department does not use sections.'
  }
];

export const ACADEMIC_FIELD_NAMES = ACADEMIC_FIELDS.map((field) => field.name);
