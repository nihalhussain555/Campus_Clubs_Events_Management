import rateLimit from 'express-rate-limit';

import { SIGNUP_RATE_LIMIT_PER_HOUR } from '../config/env.js';

// Credential stuffing wants many attempts per minute, so login gets a tight
// budget while signup and profile reads stay comfortable for normal use.
export const loginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 10,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  skipSuccessfulRequests: true,
  message: { message: 'Too many login attempts. Please try again later.' },
});

export const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 200,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  message: { message: 'Too many requests. Please try again later.' },
});

// Registration is open and writes a document plus two bcrypt hashes, so it is
// both a spam target and a CPU cost. Tunable because an address here is usually
// a whole campus's shared egress - see SIGNUP_RATE_LIMIT_PER_HOUR.
export const signupLimiter = rateLimit({
  windowMs: 60 * 60 * 1000,
  limit: SIGNUP_RATE_LIMIT_PER_HOUR,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  message: {
    message:
      'Too many accounts are being created from here. Please try again later, ' +
      'or ask an administrator to open your account if this is unexpected.',
  },
});

// The setup endpoint accepts a token that a legitimate holder may need to
// retry after a validation mistake, so successes are free but guesses are not.
export const passwordSetupLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 10,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  skipSuccessfulRequests: true,
  message: {
    message: 'Too many password setup attempts. Please try again later.',
  },
});

// Password recovery runs without email or OTP, so its two open steps need
// their own budgets. Naming a registered email only reveals a question the
// account already chose in public words, but it is reachable anonymously, so
// it is capped. Checking the answer is the single guessable step in the flow
// and the tightest limit lives there; unlike the setup endpoint, a correct
// answer also counts against it, because a guesser who is right is done.
export const recoveryStartLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 10,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  message: {
    message: 'Too many recovery attempts. Please try again later.',
  },
});

export const recoveryAnswerLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 5,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  message: {
    message:
      'Too many answer attempts. Please try again in a few minutes or ask an administrator to reset your password.',
  },
});

// Groq calls spend real quota.
export const agentLimiter = rateLimit({
  windowMs: 60 * 1000,
  limit: 20,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  message: { message: 'AI assistant is rate limited. Please slow down.' },
});

// Leaderboards are aggregation queries and the frontend refreshes them on a
// timer, so the read budget is generous but not unlimited.
export const gamificationReadLimiter = rateLimit({
  windowMs: 5 * 60 * 1000,
  limit: 200,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  message: { message: 'Too many leaderboard requests. Please slow down.' },
});

// Awarding points writes several documents and re-checks every badge for the
// student, so repeats are throttled hard. Legitimate batch awards stay well
// inside this: one call can credit 50 students.
export const gamificationWriteLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 60,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  message: { message: 'Too many award requests. Please try again later.' },
});

// The campus map refetches its feed when filters change, and a whole cohort
// opens it around the same announcement. Read-only and small payloads, so the
// budget is roomier than the leaderboard's.
export const campusReadLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 600,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  message: { message: 'Too many map requests. Please slow down.' },
});

// Creating a location is a rare admin action, and the body may carry an inline
// image, so repeats cost real storage.
export const campusWriteLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 120,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  message: {
    message: 'Too many location updates. Please try again later.',
  },
});

// Each routing call asks a third-party service to do pathfinding on our behalf,
// and that service rate limits by source address - so a client hammering the
// proxy gets the whole campus blocked. The cap sits below the public OSRM
// instance's own allowance and above what a person panning between buildings
// can produce.
export const routeLimiter = rateLimit({
  windowMs: 60 * 1000,
  limit: 20,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  message: {
    message:
      'Directions are rate limited. Please wait a moment before asking for ' +
      'another route.',
  },
});

