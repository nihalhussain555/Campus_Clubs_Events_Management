// Event status is derived, never trusted from the stored field: a row created
// last term still says 'upcoming' in the database. This helper used to live
// inside controllers/eventController.js; it moved here so the campus map feed
// reports exactly the status the events pages report rather than a second copy
// that can drift.
//
// Mirrors frontend/src/utils/eventStatus.js in meaning.
export const getCurrentStatus = (
  event,
  cancelled = event.status === 'cancelled'
) => {
  if (cancelled) {
    return 'cancelled';
  }

  const now = new Date();
  const start = new Date(event.date);
  const end = new Date(event.endDate);

  if (now < start) {
    return 'upcoming';
  }

  if (now >= start && now <= end) {
    return 'ongoing';
  }

  return 'completed';
};
