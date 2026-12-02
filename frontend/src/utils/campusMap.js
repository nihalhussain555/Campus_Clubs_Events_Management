import {
  BedDouble,
  Building2,
  Car,
  Coffee,
  Dumbbell,
  FlaskConical,
  Presentation,
  Theater,
  Users,
  Warehouse,
  Wrench
} from 'lucide-react';

// Presentation for the categories the server publishes. The ids are the
// backend's (/api/campus/meta -> categories); a new one added there still
// renders, it just falls back to the neutral pin below until it is styled here.
const FALLBACK = { color: '#073c57', tag: 'PL', Glyph: Building2 };

export const CATEGORY_STYLES = {
  academic_building: { color: '#145f82', tag: 'AB', Glyph: Building2 },
  department: { color: '#0f766e', tag: 'DP', Glyph: Presentation },
  library: { color: '#6d28d9', tag: 'LB', Glyph: Warehouse },
  cafeteria: { color: '#c2410c', tag: 'CF', Glyph: Coffee },
  auditorium: { color: '#be123c', tag: 'AU', Glyph: Theater },
  seminar_hall: { color: '#a16207', tag: 'SH', Glyph: Users },
  laboratory: { color: '#0e7490', tag: 'LA', Glyph: FlaskConical },
  sports_ground: { color: '#15803d', tag: 'SP', Glyph: Dumbbell },
  club_space: { color: '#4338ca', tag: 'CS', Glyph: Users },
  parking: { color: '#475569', tag: 'PK', Glyph: Car },
  hostel: { color: '#9d174d', tag: 'HS', Glyph: BedDouble },
  facility: { color: '#334155', tag: 'FA', Glyph: Wrench }
};

export const categoryStyle = (id) => CATEGORY_STYLES[id] || FALLBACK;

export const categoryLabel = (categories, id) =>
  (categories || []).find((item) => item.id === id)?.label ||
  CATEGORY_STYLES[id]?.tag ||
  id ||
  'Place';

// Which filter pill a category belongs to. "Buildings" is the rooms people walk
// into for academic work; "Facilities" is everything else on the grounds; a place
// with clubs attached also answers to "Club spaces" regardless of its category,
// because that is how students look for them.
const BUILDING_CATEGORIES = [
  'academic_building',
  'department',
  'library',
  'auditorium',
  'seminar_hall',
  'laboratory'
];

const FACILITY_CATEGORIES = [
  'cafeteria',
  'sports_ground',
  'parking',
  'hostel',
  'facility'
];

export const SCOPES = [
  { id: 'all', label: 'All places' },
  { id: 'events', label: 'Event venues' },
  { id: 'buildings', label: 'Buildings' },
  { id: 'facilities', label: 'Facilities' },
  { id: 'clubs', label: 'Club spaces' }
];

export const TIME_FILTERS = [
  { id: 'any', label: 'Any time' },
  { id: 'now', label: 'Happening now' },
  { id: 'today', label: "Today" },
  { id: 'week', label: 'Next 7 days' }
];

export const inScope = (location, scope, eventsHere) => {
  if (scope === 'all') return true;
  if (scope === 'events') return eventsHere.length > 0;
  if (scope === 'buildings') return BUILDING_CATEGORIES.includes(location.category);
  if (scope === 'facilities') return FACILITY_CATEGORIES.includes(location.category);
  if (scope === 'clubs') {
    return (
      location.category === 'club_space' ||
      (location.clubs || []).length > 0
    );
  }

  return true;
};

const sameDay = (a, b) =>
  a.getFullYear() === b.getFullYear() &&
  a.getMonth() === b.getMonth() &&
  a.getDate() === b.getDate();

// Status comes from the server, derived from the event's own timestamps, so a
// marker and the event card can never disagree. These predicates are only about
// the time window the student asked for.
export const matchesTime = (event, filter, now = new Date()) => {
  const start = new Date(event.date);
  const end = new Date(event.endDate);

  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) return false;

  if (filter === 'now') return event.status === 'ongoing';

  if (filter === 'today') {
    return (
      sameDay(start, now) ||
      sameDay(end, now) ||
      (start < now && end > now)
    );
  }

  if (filter === 'week') {
    const limit = now.getTime() + 7 * 86400000;
    return end.getTime() >= now.getTime() && start.getTime() <= limit;
  }

  return true;
};

const HIDDEN_STATUSES = new Set(['cancelled', 'completed']);

export const eventVisible = (event, timeFilter) =>
  !HIDDEN_STATUSES.has(event.status) && matchesTime(event, timeFilter);

// One search box has to find a building by its name, a place by what is in it, a
// club by who meets there, and an event by what it is called - so it looks across
// all four and reports whether anything matched, rather than needing a field
// selector.
export const locationMatchesSearch = (location, events, term) => {
  if (!term) return true;

  const needle = term.toLowerCase();

  const haystack = [
    location.name,
    location.code,
    location.description,
    categoryLabel(null, location.category),
    ...(location.facilities || []),
    ...(location.clubs || []).map((club) => club?.clubName),
    ...events.map((event) => event.title),
    ...events.map((event) => event.club?.clubName),
    ...events.map((event) => event.locationText)
  ]
    .filter(Boolean)
    .join(' ')
    .toLowerCase();

  return needle
    .split(/\s+/)
    .filter(Boolean)
    .every((word) => haystack.includes(word));
};

export const formatDistance = (meters) => {
  if (!Number.isFinite(meters)) return '';
  if (meters < 1000) return `${Math.round(meters)} m`;
  return `${(meters / 1000).toFixed(meters < 10000 ? 1 : 0)} km`;
};

export const formatDuration = (seconds) => {
  if (!Number.isFinite(seconds)) return '';
  const minutes = Math.max(1, Math.round(seconds / 60));
  if (minutes < 60) return `${minutes} min`;
  return `${Math.floor(minutes / 60)} h ${minutes % 60} min`;
};

export const formatTime = (value) => {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
};

export const formatDay = (value) => {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleDateString([], {
    weekday: 'short',
    day: 'numeric',
    month: 'short'
  });
};

export const formatDateTimeRange = (start, end) => {
  const a = new Date(start);
  const b = new Date(end);

  if (Number.isNaN(a.getTime())) return '';
  if (Number.isNaN(b.getTime())) return formatDay(a);

  const same = sameDay(a, b);

  return same
    ? `${formatDay(a)}, ${formatTime(a)} - ${formatTime(b)}`
    : `${formatDay(a)} ${formatTime(a)} - ${formatDay(b)} ${formatTime(b)}`;
};

export const STATUS_STYLES = {
  ongoing: 'border-emerald-300 bg-emerald-50 text-emerald-800',
  upcoming: 'border-[#bcddeb] bg-[#e8f5fb] text-[#145f82]',
  completed: 'border-slate-300 bg-slate-100 text-slate-600',
  cancelled: 'border-red-300 bg-red-50 text-red-700'
};

export const STATUS_LABELS = {
  ongoing: 'Happening now',
  upcoming: 'Upcoming',
  completed: 'Finished',
  cancelled: 'Cancelled'
};

// The text printed inside a map pin: a building code when the admin set one,
// otherwise the category's two-letter tag. Kept short so the pin never needs a
// second line at the default size.
export const markerLabel = (location) => {
  const code = String(location.code || '').trim();

  if (code) return code.slice(0, 4).toUpperCase();

  return categoryStyle(location.category).tag;
};

// Leaflet's divIcon takes an HTML string, which is why the pin is drawn in CSS
// rather than as a lucide component.
export const buildMarkerIcon = (L, location, { eventCount, active } = {}) => {
  const style = categoryStyle(location.category);
  const badge = eventCount
    ? `<span class="campus-pin-badge">${eventCount > 9 ? '9+' : eventCount}</span>`
    : '';

  return L.divIcon({
    className: `campus-pin-wrap ${active ? 'is-active' : ''}`,
    html:
      `<span class="campus-pin" style="--pin:${style.color}">` +
      `<i>${markerLabel(location)}</i>` +
      badge +
      '</span>',
    iconSize: [40, 46],
    iconAnchor: [20, 44],
    popupAnchor: [0, -42]
  });
};

export const buildRouteEndpointIcon = (L, role) =>
  L.divIcon({
    className: 'campus-pin-wrap',
    html: `<span class="campus-endpoint" data-role="${role}">${
      role === 'start' ? 'A' : 'B'
    }</span>`,
    iconSize: [26, 26],
    iconAnchor: [13, 13]
  });
