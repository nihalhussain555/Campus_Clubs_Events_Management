import mongoose from 'mongoose';

import CampusLocation from '../models/CampusLocation.js';
import Event from '../models/Event.js';
import Club from '../models/Club.js';

import { canManageEvent } from '../middleware/permissions.js';
import { getCurrentStatus } from '../utils/eventStatus.js';
import { CAMPUS_MAP_CENTER, CAMPUS_MAP_ZOOM } from '../config/env.js';
import {
  LOCATION_CATEGORIES,
  LOCATION_LIMITS,
  COORDINATE_REQUIREMENT_TEXT,
  nameFailure,
  normalizeName,
  nameFilter,
  descriptionFailure,
  normalizeDescription,
  codeFailure,
  normalizeCode,
  categoryFailure,
  facilitiesFailure,
  normalizeFacilities,
  coordinateFailure,
  normalizeCoordinates,
  imageFailure,
  normalizeImage,
  venueMatchKey
} from '../utils/campusLocations.js';
import {
  WALKING_KMH,
  externalDirections,
  fetchWalkingRoute,
  routingAvailable,
  straightLineMeters,
  walkingMinutes
} from '../services/routingService.js';

// =====================================================
// HELPERS
// =====================================================

// `field` lets the admin form put the message next to the input that caused it,
// the same convention /auth/signup uses.
const fail = (res, status, message, field) =>
  res.status(status).json({
    success: false,
    message,
    ...(field ? { field } : {})
  });

const isValidId = (value) =>
  typeof value === 'string' && mongoose.isValidObjectId(value);

const clamp = (value, min, max, fallback) => {
  const num = Number(value);
  if (!Number.isFinite(num)) return fallback;
  return Math.min(max, Math.max(min, Math.round(num)));
};

const shapeClub = (club) =>
  club ? { id: String(club._id), clubName: club.clubName } : null;

// What every campus endpoint hands the client. `visible` is included because the
// admin list renders it; the student-facing feed only ever contains true rows.
const shapeLocation = (doc) => ({
  id: String(doc._id),
  name: doc.name,
  code: doc.code || '',
  description: doc.description || '',
  category: doc.category,
  latitude: doc.latitude,
  longitude: doc.longitude,
  image: doc.image || '',
  clubs: (doc.clubs || []).map(shapeClub).filter(Boolean),
  facilities: doc.facilities || [],
  visible: Boolean(doc.visible),
  createdAt: doc.createdAt,
  updatedAt: doc.updatedAt
});

const CLUB_POPULATE = {
  path: 'clubs',
  select: 'clubName',
  options: { sort: { clubName: 1 } }
};

// Events are matched to a place either by an explicit link or, for records that
// predate the map, by an exact (case-insensitive) equality between the free-text
// venue and a location's name or code. Nothing is guessed from similarity: a
// partial match would put an event in the wrong building, which is worse than
// leaving it off the map and telling the admin why.
const buildNameIndex = (locations) => {
  const index = new Map();

  locations.forEach((loc) => {
    const keys = [loc.name, loc.code]
      .filter((value) => typeof value === 'string' && value.trim())
      .map(venueMatchKey);

    keys.forEach((key) => {
      // First writer wins, so two places sharing a code cannot silently flip
      // an event between them on each reload.
      if (!index.has(key)) index.set(key, String(loc._id));
    });
  });

  return index;
};

const EVENT_FIELDS =
  'title description date endDate location category activityType capacity ' +
  'registeredStudents club campusLocation certificateEnabled status';

const shapeMapEvent = (event, locationsById, userId, venueSource) => {
  const locationId = event.campusLocation
    ? String(event.campusLocation)
    : null;

  const location = locationId ? locationsById.get(locationId) : null;
  const registered = (event.registeredStudents || []).map(String);

  return {
    id: String(event._id),
    title: event.title,
    description: event.description || '',
    date: event.date,
    endDate: event.endDate,
    // Derived, exactly as the events pages derive it, so a marker and the event
    // card can never disagree about whether something is still running.
    status: getCurrentStatus(event),
    category: event.category || 'General',
    activityType: event.activityType || 'event',
    capacity: Number(event.capacity) || 0,
    registeredCount: registered.length,
    spotsLeft: Math.max(0, (Number(event.capacity) || 0) - registered.length),
    isRegistered: Boolean(userId) && registered.includes(String(userId)),
    certificateEnabled: event.certificateEnabled !== false,
    club: shapeClub(event.club),
    locationId,
    locationName: location?.name || '',
    locationCode: location?.code || '',
    // The organiser's own wording, kept so "Hall 2, Block C" survives even
    // though the map only knows "Hall 2".
    locationText: event.location || '',
    venueSource,
  };
};

// A hidden place takes its events off the map with it, but the event keeps its
// link, so publishing the place again restores them.
const UNPLACED_REASONS = {
  'no-venue': 'No campus location is assigned and the venue text matches no ' +
    'mapped place.',
  'unmapped-venue': 'The venue text does not match any mapped place.',
  'hidden-venue': 'The assigned location is hidden from the map.'
};

const isOffCampus = (text) =>
  /online|virtual|webinar|zoom|meet/i.test(String(text || ''));

// =====================================================
// GET /api/campus/meta
// The catalogue the admin form builds itself from.
// =====================================================

export const getCampusMeta = async (req, res) => {
  try {
    const [visibleCount, totalCount] = await Promise.all([
      CampusLocation.countDocuments({ visible: true }),
      CampusLocation.countDocuments({})
    ]);

    return res.status(200).json({
      success: true,
      categories: LOCATION_CATEGORIES,
      limits: LOCATION_LIMITS,
      coordinateHint: COORDINATE_REQUIREMENT_TEXT,
      view: {
        center: CAMPUS_MAP_CENTER,
        zoom: CAMPUS_MAP_ZOOM
      },
      routing: {
        available: routingAvailable(),
        profile: 'foot',
        paceKmh: WALKING_KMH
      },
      counts: { visible: visibleCount, total: totalCount }
    });
  } catch (error) {
    console.error('Campus meta error:', error);
    return fail(res, 500, 'Failed to load map configuration');
  }
};

// =====================================================
// GET /api/campus/map
// One request carrying everything the map needs to draw:
// visible places plus the events that sit in them.
// =====================================================

export const getMapFeed = async (req, res) => {
  try {
    const days = clamp(req.query.days, 1, 365, 60);
    const now = new Date();
    const until = new Date(now.getTime() + days * 86400000);
    const userId = req.user?.id || req.user?._id;

    const locationDocs = await CampusLocation.find({ visible: true })
      .sort({ name: 1 })
      .populate(CLUB_POPULATE);

    const locations = locationDocs.map(shapeLocation);
    const locationsById = new Map(
      locationDocs.map((doc) => [String(doc._id), doc])
    );
    const nameIndex = buildNameIndex(locationDocs);

    // Overlap, not "starts in the window": an event that began yesterday and
    // runs until tonight is still happening, and a three-day fest starting
    // tomorrow belongs on the map today.
    const eventDocs = await Event.find({
      status: { $ne: 'cancelled' },
      endDate: { $gte: now },
      date: { $lte: until }
    })
      .select(EVENT_FIELDS)
      .populate('club', 'clubName')
      .sort({ date: 1 })
      .limit(1000)
      .lean();

    const events = [];
    const unplacedEvents = [];

    eventDocs.forEach((event) => {
      const linkedId = event.campusLocation
        ? String(event.campusLocation)
        : null;

      if (linkedId && locationsById.has(linkedId)) {
        events.push(shapeMapEvent(event, locationsById, userId, 'link'));
        return;
      }

      const key = venueMatchKey(event.location);

      const matchedId = key ? nameIndex.get(key) : undefined;

      if (matchedId) {
        // Stamped so the map and the admin queue can show how confident the
        // placement is: a name match is editable, a stored link is authoritative.
        event.campusLocation = matchedId;
        events.push(shapeMapEvent(event, locationsById, userId, 'name'));
        return;
      }

      const reason = linkedId
        ? 'hidden-venue'
        : isOffCampus(event.location)
          ? 'no-venue'
          : 'unmapped-venue';

      unplacedEvents.push({
        id: String(event._id),
        title: event.title,
        date: event.date,
        endDate: event.endDate,
        status: getCurrentStatus(event),
        locationText: event.location || '',
        club: shapeClub(event.club),
        reason,
        reasonText: UNPLACED_REASONS[reason]
      });
    });

    // Leaflet's fitBounds wants [[south, west], [north, east]].
    const bounds = locations.length
      ? [
          [
            Math.min(...locations.map((l) => l.latitude)),
            Math.min(...locations.map((l) => l.longitude))
          ],
          [
            Math.max(...locations.map((l) => l.latitude)),
            Math.max(...locations.map((l) => l.longitude))
          ]
        ]
      : null;

    return res.status(200).json({
      success: true,
      generatedAt: now.toISOString(),
      window: { from: now, to: until, days },
      bounds,
      locations,
      events,
      unplacedEvents: unplacedEvents.slice(0, 50),
      counts: {
        locations: locations.length,
        events: events.length,
        unplacedEvents: unplacedEvents.length
      }
    });
  } catch (error) {
    console.error('Campus map feed error:', error);
    return fail(res, 500, 'Failed to load campus map data');
  }
};

// =====================================================
// GET /api/campus/locations
// The plain place list. Students get published rows only; an admin may ask for
// everything, which is what the management table needs.
// =====================================================

export const listLocations = async (req, res) => {
  try {
    const isAdmin = req.user?.effectiveRole === 'admin';
    const wantAll = isAdmin && ['1', 'true', 'all'].includes(
      String(req.query.all ?? '').toLowerCase()
    );

    const docs = await CampusLocation.find(wantAll ? {} : { visible: true })
      .sort({ category: 1, name: 1 })
      .populate(CLUB_POPULATE);

    return res.status(200).json({
      success: true,
      count: docs.length,
      includesHidden: wantAll,
      locations: docs.map(shapeLocation)
    });
  } catch (error) {
    console.error('Campus locations error:', error);
    return fail(res, 500, 'Failed to load campus locations');
  }
};

// =====================================================
// CLUB LINK VALIDATION
// =====================================================

// Referencing a club that does not exist would render as an empty chip forever,
// so the ids are resolved against the collection and a miss is reported rather
// than dropped.
const resolveClubIds = async (value) => {
  if (value === undefined || value === null || value === '') {
    return { ids: null };
  }

  const list = Array.isArray(value) ? value : [value];

  if (list.length > 50) {
    return {
      error: 'A location can be associated with at most 50 clubs'
    };
  }

  const requested = [...new Set(list.map((item) => String(item)))];

  if (requested.some((item) => !isValidId(item))) {
    return { error: 'Club list contains an invalid id' };
  }

  if (!requested.length) return { ids: [] };

  const found = await Club.find({ _id: { $in: requested } })
    .distinct('_id');

  const known = new Set(found.map((id) => String(id)));
  const missing = requested.filter((id) => !known.has(id));

  if (missing.length) {
    return {
      error:
        `${missing.length} club in the list does not exist. ` +
        'Refresh the form and choose from the available clubs.'
    };
  }

  return { ids: requested };
};

// Shared by create and update so both accept exactly the same payload shape.
// Returns { values } on success, or { field, error, status? } on the first
// problem - `status` only ever set by the image rule, where an oversized
// payload is a different kind of rejection from a malformed one.
const readLocationBody = (body, { partial = false } = {}) => {
  const source = body || {};
  const out = {};
  const given = (key) => source[key] !== undefined;

  if (!partial || given('name')) {
    const label = nameFailure(source.name);
    if (label) return { field: 'name', error: label };
    out.name = normalizeName(source.name);
  }

  if (given('code')) {
    const label = codeFailure(source.code);
    if (label) return { field: 'code', error: label };
    out.code = normalizeCode(source.code);
  }

  if (!partial || given('description')) {
    const label = descriptionFailure(source.description);
    if (label) return { field: 'description', error: label };
    out.description = normalizeDescription(source.description);
  }

  if (!partial || given('category')) {
    const label = categoryFailure(source.category);
    if (label) return { field: 'category', error: label };
    out.category = source.category;
  }

  if (!partial || given('latitude') || given('longitude')) {
    const label = coordinateFailure(source.latitude, source.longitude);
    if (label) return { field: 'latitude', error: label };
    Object.assign(out, normalizeCoordinates(source.latitude, source.longitude));
  }

  if (given('facilities')) {
    const label = facilitiesFailure(source.facilities);
    if (label) return { field: 'facilities', error: label };
    out.facilities = normalizeFacilities(source.facilities);
  }

  if (given('image')) {
    const label = imageFailure(source.image);
    if (label) {
      return {
        field: 'image',
        error: label.message,
        status: label.status
      };
    }
    out.image = normalizeImage(source.image);
  }

  if (given('visible')) {
    out.visible = Boolean(source.visible);
  }

  return { values: out };
};

const duplicateResponse = (res, existing) =>
  fail(
    res,
    409,
    `"${existing.name}" is already on the map. Edit that entry instead of ` +
      'adding a second one, or give this place a different name.',
    'name'
  );

const isDuplicateKeyError = (error) =>
  error?.code === 11000 || /duplicate key/i.test(error?.message || '');

// =====================================================
// POST /api/campus/locations
// ADMIN
// =====================================================

export const createLocation = async (req, res) => {
  try {
    const { values, field, error, status } = readLocationBody(req.body);
    if (error) return fail(res, status || 400, error, field);

    const clash = await CampusLocation.findOne(nameFilter(values.name)).select(
      'name'
    );
    if (clash) return duplicateResponse(res, clash);

    const clubs = await resolveClubIds(req.body?.clubs);
    if (clubs.error) return fail(res, 400, clubs.error, 'clubs');

    const userId = req.user?.id || req.user?._id || null;

    const created = await CampusLocation.create({
      ...values,
      clubs: clubs.ids ?? [],
      createdBy: userId,
      updatedBy: userId
    });

    const populated = await CampusLocation.findById(created._id).populate(
      CLUB_POPULATE
    );

    return res.status(201).json({
      success: true,
      message: 'Location added to the campus map',
      location: shapeLocation(populated)
    });
  } catch (error) {
    if (isDuplicateKeyError(error)) {
      return fail(
        res,
        409,
        'Another administrator saved a location with that name at the same ' +
          'time. Please reload the list and try again.',
        'name'
      );
    }

    if (error?.name === 'ValidationError') {
      const first = Object.values(error.errors)[0];
      return fail(res, 400, first?.message || 'Invalid location', first?.path);
    }

    console.error('Create campus location error:', error);
    return fail(res, 500, 'Failed to add the location');
  }
};

// =====================================================
// PUT /api/campus/locations/:id
// ADMIN - partial update: only the keys present in the body move.
// =====================================================

export const updateLocation = async (req, res) => {
  try {
    const { id } = req.params;

    if (!isValidId(id)) return fail(res, 400, 'Unknown location');

    const existing = await CampusLocation.findById(id);

    if (!existing) return fail(res, 404, 'Location not found');

    const { values, field, error, status } = readLocationBody(req.body, {
      partial: true
    });
    if (error) return fail(res, status || 400, error, field);

    if (values.name && values.name.toLowerCase() !== existing.name.toLowerCase()) {
      const clash = await CampusLocation.findOne(nameFilter(values.name))
        .where('_id')
        .ne(existing._id)
        .select('name');

      if (clash) return duplicateResponse(res, clash);
    }

    let clubIds = existing.clubs;

    if (req.body?.clubs !== undefined) {
      const clubs = await resolveClubIds(req.body.clubs);
      if (clubs.error) return fail(res, 400, clubs.error, 'clubs');
      clubIds = clubs.ids ?? [];
    }

    Object.assign(existing, values, {
      clubs: clubIds,
      updatedBy: req.user?.id || req.user?._id || existing.updatedBy
    });

    await existing.save();

    const populated = await CampusLocation.findById(existing._id).populate(
      CLUB_POPULATE
    );

    return res.status(200).json({
      success: true,
      message: 'Location updated',
      location: shapeLocation(populated)
    });
  } catch (error) {
    if (isDuplicateKeyError(error)) {
      return fail(
        res,
        409,
        'That name was taken by another save. Please choose a different name.',
        'name'
      );
    }

    if (error?.name === 'ValidationError') {
      const first = Object.values(error.errors)[0];
      return fail(res, 400, first?.message || 'Invalid location', first?.path);
    }

    console.error('Update campus location error:', error);
    return fail(res, 500, 'Failed to update the location');
  }
};

// =====================================================
// DELETE /api/campus/locations/:id
// ADMIN
// =====================================================

export const deleteLocation = async (req, res) => {
  try {
    const { id } = req.params;

    if (!isValidId(id)) return fail(res, 400, 'Unknown location');

    const existing = await CampusLocation.findById(id).select('name');

    if (!existing) return fail(res, 404, 'Location not found');

    const removed = await CampusLocation.deleteOne({ _id: id });

    // Detaching rather than blocking keeps deletion possible, and clearing the
    // reference stops events pointing at a document that no longer exists from
    // coming back as an empty venue row.
    const detached = await Event.updateMany(
      { campusLocation: id },
      { $set: { campusLocation: null } }
    );

    return res.status(200).json({
      success: true,
      message:
        `"${existing.name}" was removed from the map.` +
        (detached.modifiedCount
          ? ` ${detached.modifiedCount} event(s) kept their text venue but are ` +
            'no longer placed on the map.'
          : ''),
      removed: removed.deletedCount === 1,
      detachedEvents: detached.modifiedCount
    });
  } catch (error) {
    console.error('Delete campus location error:', error);
    return fail(res, 500, 'Failed to remove the location');
  }
};

// =====================================================
// GET /api/campus/venue-queue
// ADMIN - upcoming events with no place on the map, each with the match the
// feed would have made. This is the work list "assign locations to events"
// needs; without it an admin cannot tell an unmapped event from a day with
// nothing on.
// =====================================================

export const getVenueQueue = async (req, res) => {
  try {
    const days = clamp(req.query.days, 1, 365, 60);
    const now = new Date();
    const until = new Date(now.getTime() + days * 86400000);

    const [eventDocs, locationDocs] = await Promise.all([
      Event.find({
        status: { $ne: 'cancelled' },
        endDate: { $gte: now },
        date: { $lte: until }
      })
        .select(EVENT_FIELDS)
        .populate('club', 'clubName')
        .sort({ date: 1 })
        .limit(500)
        .lean(),
      CampusLocation.find({ visible: true })
        .select('name code latitude longitude')
        .lean()
    ]);

    const nameIndex = buildNameIndex(locationDocs);
    const visibleIds = new Set(locationDocs.map((doc) => String(doc._id)));

    const queue = eventDocs
      .filter((event) => {
        const linked = event.campusLocation
          ? String(event.campusLocation)
          : null;
        return !linked || !visibleIds.has(linked);
      })
      .map((event) => {
        const key = venueMatchKey(event.location);

        return {
          id: String(event._id),
          title: event.title,
          date: event.date,
          endDate: event.endDate,
          status: getCurrentStatus(event),
          locationText: event.location || '',
          club: shapeClub(event.club),
          currentLocationId: visibleIds.has(String(event.campusLocation || ''))
            ? String(event.campusLocation)
            : null,
          suggestedLocationId: key ? nameIndex.get(key) || null : null,
          offCampus: isOffCampus(event.location)
        };
      });

    return res.status(200).json({
      success: true,
      days,
      locations: locationDocs.map((doc) => ({
        id: String(doc._id),
        name: doc.name,
        code: doc.code || ''
      })),
      count: queue.length,
      queue
    });
  } catch (error) {
    console.error('Campus venue queue error:', error);
    return fail(res, 500, 'Failed to load the venue queue');
  }
};

// =====================================================
// PUT /api/campus/venue
// ADMIN, or the leader of the club running the event.
// Body: { eventId, locationId|null }
// =====================================================

export const assignVenue = async (req, res) => {
  try {
    const { eventId, locationId } = req.body || {};

    if (!isValidId(eventId)) return fail(res, 400, 'Unknown event', 'eventId');

    if (locationId !== null && locationId !== undefined && locationId !== '') {
      if (!isValidId(locationId)) {
        return fail(res, 400, 'Unknown location', 'locationId');
      }
    }

    const event = await Event.findById(eventId).select('title campusLocation club status');

    if (!event) return fail(res, 404, 'Event not found', 'eventId');

    // Admins manage the map; a club leader may still place their own event in a
    // mapped building from here. Nobody else can move an event.
    if (!(await canManageEvent(req.user, event._id))) {
      return fail(res, 403, 'Access denied. You do not run this event.', 'eventId');
    }

    const nextId =
      locationId === null || locationId === undefined || locationId === ''
        ? null
        : locationId;

    let location = null;

    if (nextId) {
      location = await CampusLocation.findById(nextId).select(
        'name visible latitude longitude'
      );

      if (!location) {
        return fail(
          res,
          400,
          'That location is no longer on the map. Please choose another.',
          'locationId'
        );
      }
    }

    event.campusLocation = nextId;
    await event.save();

    return res.status(200).json({
      success: true,
      message: location
        ? `"${event.title}" is now shown at ${location.name}.`
        : `"${event.title}" is no longer placed on the map.`,
      event: {
        id: String(event._id),
        title: event.title,
        campusLocation: nextId,
        locationName: location?.name || '',
        // Surfaced so the UI can warn that a hidden venue stays off the map
        // until it is published again.
        locationVisible: location ? Boolean(location.visible) : null
      }
    });
  } catch (error) {
    console.error('Assign venue error:', error);
    return fail(res, 500, 'Failed to assign the venue');
  }
};

// =====================================================
// POST /api/campus/route
// Body: { origin: {latitude, longitude}, destination: {latitude, longitude} }
// =====================================================

export const getWalkingRoute = async (req, res) => {
  try {
    const origin = req.body?.origin;
    const destination = req.body?.destination;

    if (!origin || !destination) {
      return fail(
        res,
        400,
        'Choose a starting point and a destination on the map',
        'origin'
      );
    }

    if (coordinateFailure(origin.latitude, origin.longitude)) {
      return fail(res, 400, COORDINATE_REQUIREMENT_TEXT, 'origin');
    }

    if (coordinateFailure(destination.latitude, destination.longitude)) {
      return fail(res, 400, COORDINATE_REQUIREMENT_TEXT, 'destination');
    }

    const from = normalizeCoordinates(origin.latitude, origin.longitude);
    const to = normalizeCoordinates(destination.latitude, destination.longitude);

    const crowFlies = straightLineMeters(from, to);

    // Two markers on the same lawn: there is nothing to route.
    if (crowFlies === 0) {
      return res.status(200).json({
        success: true,
        routed: false,
        samePoint: true,
        straightLine: { distanceMeters: 0 },
        external: null,
        message: 'Start and destination are the same place.'
      });
    }

    const external = externalDirections(from, to);
    const route = await fetchWalkingRoute(from, to);

    if (!route.ok) {
      return res.status(200).json({
        success: true,
        routed: false,
        reason: route.reason,
        // The distance is real geometry; the minutes are an arithmetic
        // consequence of a stated pace. Both are labelled so neither reads as a
        // route the routing engine confirmed.
        straightLine: {
          distanceMeters: crowFlies,
          estimatedMinutes: walkingMinutes(crowFlies),
          basis: `Straight-line distance; the estimate is ${WALKING_KMH} km/h ` +
            'and ignores walls, stairs and paths.'
        },
        external,
        message:
          route.reason === 'disabled'
            ? 'No routing service is configured for this deployment, so the ' +
              'distance shown is straight-line only.'
            : 'The routing service is unavailable right now, so the distance ' +
              'shown is straight-line only. Use a navigation app for walking ' +
              'directions.'
      });
    }

    return res.status(200).json({
      success: true,
      routed: true,
      provider: route.provider,
      profile: 'foot',
      route: {
        distanceMeters: route.distanceMeters,
        durationSeconds: route.durationSeconds,
        minutes: Math.max(1, Math.round(route.durationSeconds / 60)),
        geometry: route.geometry
      },
      straightLine: { distanceMeters: crowFlies },
      external
    });
  } catch (error) {
    console.error('Campus route error:', error);
    return fail(res, 500, 'Failed to get directions');
  }
};
