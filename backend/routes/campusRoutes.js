import express from 'express';

import {
  getCampusMeta,
  getMapFeed,
  listLocations,
  createLocation,
  updateLocation,
  deleteLocation,
  getVenueQueue,
  assignVenue,
  getWalkingRoute
} from '../controllers/campusController.js';

import {
  verifyToken,
  verifyAdmin
} from '../middleware/authMiddleware.js';

import {
  campusReadLimiter,
  campusWriteLimiter,
  routeLimiter
} from '../middleware/rateLimiters.js';

const router = express.Router();

// The map is for signed-in students, like the rest of the platform. Nothing on
// this router is public: the feed names every building and which club sits in
// it, which is not information to hand to an unauthenticated scrape.
router.use(verifyToken);

// -----------------------------------------------------
// READS
// -----------------------------------------------------

router.get('/meta', campusReadLimiter, getCampusMeta);
router.get('/map', campusReadLimiter, getMapFeed);
router.get('/locations', campusReadLimiter, listLocations);

// -----------------------------------------------------
// LOCATION MANAGEMENT (admin only)
// -----------------------------------------------------

// Adding a building is a mapping decision, not a club one, so it is restricted
// to administrators. A club leader can still place their own event in a location
// that already exists - see PUT /venue, which checks event ownership.
router.post('/locations', verifyAdmin, campusWriteLimiter, createLocation);
router.put('/locations/:id', verifyAdmin, campusWriteLimiter, updateLocation);
router.delete(
  '/locations/:id',
  verifyAdmin,
  campusWriteLimiter,
  deleteLocation
);

router.get('/venue-queue', verifyAdmin, campusReadLimiter, getVenueQueue);
router.put('/venue', campusWriteLimiter, assignVenue);

// -----------------------------------------------------
// DIRECTIONS
// -----------------------------------------------------

// Proxied to a pedestrian-profile routing engine. Capped per address because
// the upstream service throttles by source IP, and one student refreshing the
// map could otherwise get the whole campus blocked.
router.post('/route', routeLimiter, getWalkingRoute);

export default router;
