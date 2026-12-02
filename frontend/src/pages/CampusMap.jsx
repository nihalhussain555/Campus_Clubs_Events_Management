import React, {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState
} from 'react';

import { Link, useNavigate } from 'react-router-dom';

import {
  MapContainer,
  Marker,
  Polyline,
  ScaleControl,
  TileLayer,
  useMap,
  useMapEvents
} from 'react-leaflet';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';

import {
  AlertTriangle,
  Building2,
  CalendarDays,
  ChevronRight,
  CircleDot,
  Crosshair,
  ExternalLink,
  Info,
  Layers,
  Locate,
  MousePointerClick,
  Navigation,
  RefreshCw,
  Route as RouteIcon,
  Search,
  Ticket,
  Users,
  X
} from 'lucide-react';

import Toast from '../components/Toast';
import EmptyState from '../components/EmptyState';
import Navbar from '../components/Navbar';
import { Skeleton } from '../components/Skeleton';

import { campusAPI, eventAPI } from '../services/api';

import {
  SCOPES,
  STATUS_LABELS,
  STATUS_STYLES,
  TIME_FILTERS,
  buildMarkerIcon,
  buildRouteEndpointIcon,
  categoryLabel,
  categoryStyle,
  eventVisible,
  formatDateTimeRange,
  formatDistance,
  formatDuration,
  inScope,
  locationMatchesSearch
} from '../utils/campusMap';

// The canonical OpenStreetMap tile server, as the module requires. It asks for
// fair use, which the read budget on /api/campus/route already respects.
const TILE_URL = 'https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png';
const TILE_ATTRIBUTION =
  '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> ' +
  'contributors';

const WORLD_VIEW = [[20, 0], 2];

// Only used before anything is mapped: an ordinary world view rather than a
// made-up centre, because the deployment's real coordinates belong in the
// database (or CAMPUS_MAP_CENTER), not in this file.
const WORLD_BOUNDS = [[-55, -175], [70, 175]];

// The map is imperative (it flies, fits and draws) while this page is declarative
// (state), so view changes are passed down as a one-shot command object. A child
// holding the map instance applies it, which keeps react-leaflet from re-creating
// the map on every render.
const MapEffects = ({ command, onClick, clickEnabled }) => {
  const map = useMap();

  const handlers = useRef({ onClick, clickEnabled });
  handlers.current = { onClick, clickEnabled };

  useMapEvents({
    click: (event) => {
      if (handlers.current.clickEnabled) {
        handlers.current.onClick(event.latlng);
      }
    }
  });

  const applied = useRef(0);

  useEffect(() => {
    if (!command || command.key === applied.current) return;
    applied.current = command.key;

    if (command.type === 'bounds' && command.bounds) {
      map.fitBounds(command.bounds, { padding: [48, 48], maxZoom: 17 });
    } else if (command.type === 'center' && command.center) {
      map.flyTo(command.center, command.zoom || 17, { duration: 0.55 });
    }
  }, [command, map]);

  return null;
};

const CountStat = ({ label, value, tone = 'slate' }) => (
  <div className="flex items-baseline gap-2">
    <span
      className={`text-2xl font-black ${
        tone === 'brand' ? 'text-[#145f82]' : 'text-black'
      }`}
    >
      {value}
    </span>
    <span className="text-xs font-bold uppercase tracking-wide text-slate-500">
      {label}
    </span>
  </div>
);

const StatusChip = ({ status }) => (
  <span
    className={`chip ${STATUS_STYLES[status] || STATUS_STYLES.upcoming}`}
  >
    {status === 'ongoing' && (
      <CircleDot size={12} className="mr-1 inline-block" />
    )}
    {STATUS_LABELS[status] || status}
  </span>
);

const CampusMap = () => {
  const navigate = useNavigate();

  const [meta, setMeta] = useState(null);
  const [feed, setFeed] = useState(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState('');
  const [toast, setToast] = useState(null);

  const [search, setSearch] = useState('');
  const [scope, setScope] = useState('all');
  const [category, setCategory] = useState('all');
  const [timeFilter, setTimeFilter] = useState('any');
  const [showLegend, setShowLegend] = useState(false);

  const [selectedId, setSelectedId] = useState(null);
  const [command, setCommand] = useState(null);
  const commandKey = useRef(0);

  const [routeMode, setRouteMode] = useState(false);
  const [origin, setOrigin] = useState(null);
  const [destination, setDestination] = useState(null);
  const [routeResult, setRouteResult] = useState(null);
  const [routeBusy, setRouteBusy] = useState(false);
  const [routeError, setRouteError] = useState('');
  const [busyEventId, setBusyEventId] = useState('');

  const user = useMemo(
    () => JSON.parse(localStorage.getItem('user') || '{}'),
    []
  );
  const isAdmin = user?.role === 'admin';

  const nextCommand = useCallback((patch) => {
    commandKey.current += 1;
    setCommand({ ...patch, key: commandKey.current });
  }, []);

  // -----------------------------------------------------
  // DATA
  // -----------------------------------------------------

  const load = useCallback(
    async ({ quiet = false } = {}) => {
      if (quiet) setRefreshing(true);
      else setLoading(true);

      setError('');

      try {
        const [metaResponse, feedResponse] = await Promise.all([
          meta ? Promise.resolve(null) : campusAPI.getMeta(),
          campusAPI.getMap()
        ]);

        if (metaResponse) setMeta(metaResponse.data);
        setFeed(feedResponse.data);

        const bounds = feedResponse.data?.bounds;

        if (bounds) {
          nextCommand({ type: 'bounds', bounds });
        } else if (metaResponse?.data?.view?.center) {
          nextCommand({
            type: 'center',
            center: [
              metaResponse.data.view.center.lat,
              metaResponse.data.view.center.lng
            ],
            zoom: metaResponse.data.view.zoom
          });
        }
      } catch (requestError) {
        setError(
          requestError.response?.data?.message ||
            'The campus map could not be loaded. Please try again.'
        );
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [meta, nextCommand]
  );

  useEffect(() => {
    load();
    // One fetch on mount; refresh is explicit so a keystroke cannot hammer the
    // API while someone is typing in the search box.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // -----------------------------------------------------
  // DERIVED VIEW
  // -----------------------------------------------------

  // Events are grouped by the place they are held in, filtered by the chosen
  // time window. Completed and cancelled events never reach this payload, so the
  // map empties itself as dates pass without a client-side timer.
  const eventsByLocation = useMemo(() => {
    const groups = new Map();

    (feed?.events || []).forEach((event) => {
      if (!eventVisible(event, timeFilter)) return;

      const list = groups.get(event.locationId) || [];
      list.push(event);
      groups.set(event.locationId, list);
    });

    groups.forEach((list) =>
      list.sort((a, b) => new Date(a.date) - new Date(b.date))
    );

    return groups;
  }, [feed, timeFilter]);

  const locations = feed?.locations || [];

  const filteredLocations = useMemo(
    () =>
      locations.filter((location) => {
        const here = eventsByLocation.get(location.id) || [];

        if (category !== 'all' && location.category !== category) return false;
        if (!inScope(location, scope, here)) return false;
        if (!locationMatchesSearch(location, here, search.trim())) return false;

        return true;
      }),
    [locations, eventsByLocation, category, scope, search]
  );

  const visibleIds = useMemo(
    () => new Set(filteredLocations.map((location) => location.id)),
    [filteredLocations]
  );

  const selected =
    filteredLocations.find((location) => location.id === selectedId) || null;

  const eventsAtSelected = selected
    ? eventsByLocation.get(selected.id) || []
    : [];

  const matchingEventCount = useMemo(
    () =>
      [...eventsByLocation.values()].reduce(
        (total, list) =>
          total + list.filter((event) => visibleIds.has(event.locationId)).length,
        0
      ),
    [eventsByLocation, visibleIds]
  );

  // Places a student can see but that nothing matched are dropped from the
  // selection; keeping a hidden marker selected would show a panel for something
  // that is not on the map.
  useEffect(() => {
    if (selectedId && !visibleIds.has(selectedId)) setSelectedId(null);
  }, [selectedId, visibleIds]);

  // -----------------------------------------------------
  // MAP INTERACTION
  // -----------------------------------------------------

  const focusLocation = useCallback(
    (location, zoom = 17) => {
      setSelectedId(location.id);
      nextCommand({
        type: 'center',
        center: [location.latitude, location.longitude],
        zoom
      });
    },
    [nextCommand]
  );

  const handleMarkerClick = useCallback(
    (location) => {
      if (routeMode && !origin) {
        setOrigin({
          kind: 'location',
          id: location.id,
          name: location.name,
          latitude: location.latitude,
          longitude: location.longitude
        });
        setRouteResult(null);
        setRouteError('');
        return;
      }

      if (routeMode && !destination) {
        setDestination({
          kind: 'location',
          id: location.id,
          name: location.name,
          latitude: location.latitude,
          longitude: location.longitude
        });
        return;
      }

      focusLocation(location);
    },
    [routeMode, origin, destination, focusLocation]
  );

  const handleMapClick = useCallback(
    (latlng) => {
      const point = {
        kind: 'point',
        name: `${latlng.lat.toFixed(5)}, ${latlng.lng.toFixed(5)}`,
        latitude: latlng.lat,
        longitude: latlng.lng
      };

      if (!origin) {
        setOrigin(point);
        setRouteResult(null);
        setRouteError('');
        return;
      }

      if (!destination) {
        setDestination(point);
        return;
      }

      setDestination(point);
    },
    [origin, destination]
  );

  // -----------------------------------------------------
  // ROUTING
  // -----------------------------------------------------

  const resetRoute = useCallback(() => {
    setRouteMode(false);
    setOrigin(null);
    setDestination(null);
    setRouteResult(null);
    setRouteError('');
  }, []);

  const requestRoute = useCallback(
    async (from, to) => {
      setRouteBusy(true);
      setRouteError('');
      setRouteResult(null);

      try {
        const response = await campusAPI.getRoute({
          origin: { latitude: from.latitude, longitude: from.longitude },
          destination: { latitude: to.latitude, longitude: to.longitude }
        });

        const payload = response.data;
        setRouteResult(payload);

        if (payload?.route?.geometry?.length) {
          const lats = payload.route.geometry.map(([lat]) => lat);
          const lngs = payload.route.geometry.map(([, lng]) => lng);

          nextCommand({
            type: 'bounds',
            bounds: [
              [Math.min(...lats), Math.min(...lngs)],
              [Math.max(...lats), Math.max(...lngs)]
            ]
          });
        }
      } catch (requestError) {
        setRouteError(
          requestError.response?.data?.message ||
            'Directions could not be fetched. Please try again.'
        );
      } finally {
        setRouteBusy(false);
      }
    },
    [nextCommand]
  );

  useEffect(() => {
    if (origin && destination) requestRoute(origin, destination);
  }, [origin, destination, requestRoute]);

  const choosePoint = (setter) => (event) => {
    const id = event.target.value;

    if (!id) {
      setter(null);
      return;
    }

    const location = locations.find((item) => item.id === id);

    if (!location) return;

    setter({
      kind: 'location',
      id: location.id,
      name: location.name,
      latitude: location.latitude,
      longitude: location.longitude
    });
  };

  // -----------------------------------------------------
  // REGISTRATION
  // -----------------------------------------------------

  const toggleRegistration = async (event) => {
    setBusyEventId(event.id);

    try {
      if (event.isRegistered) {
        await eventAPI.unregisterFromEvent(event.id);
        setToast({ message: 'Your seat has been released.', type: 'info' });
      } else {
        await eventAPI.registerForEvent(event.id);
        setToast({
          message: `Registered for "${event.title}".`,
          type: 'success'
        });
      }

      await load({ quiet: true });
    } catch (requestError) {
      setToast({
        message: requestError.duplicate
          ? 'You are already registered for this event.'
          : requestError.response?.data?.message ||
            'That action did not go through.',
        type: requestError.duplicate ? 'info' : 'error'
      });
    } finally {
      setBusyEventId('');
    }
  };

  // -----------------------------------------------------
  // SEARCH RESULTS
  // -----------------------------------------------------

  // Searching must find an event or a club, not only a building, so the results
  // rail lists matched events separately and focuses their place when clicked.
  const searchResults = useMemo(() => {
    const term = search.trim().toLowerCase();

    if (!term) return null;

    const events = (feed?.events || [])
      .filter((event) =>
        [event.title, event.club?.clubName, event.locationName, event.locationText]
          .filter(Boolean)
          .join(' ')
          .toLowerCase()
          .includes(term)
      )
      .slice(0, 8);

    return { events };
  }, [search, feed]);

  const startDirectionsTo = (location) => {
    setRouteMode(true);
    setRouteResult(null);
    setRouteError('');
    setOrigin(null);
    setDestination({
      kind: 'location',
      id: location.id,
      name: location.name,
      latitude: location.latitude,
      longitude: location.longitude
    });
    setToast({
      message: 'Now click where you are starting from.',
      type: 'info'
    });
  };

  // -----------------------------------------------------
  // RENDER
  // -----------------------------------------------------

  const icons = useMemo(() => {
    const cache = new Map();
    const routeIcons = {
      start: buildRouteEndpointIcon(L, 'start'),
      end: buildRouteEndpointIcon(L, 'end')
    };

    return {
      cache,
      routeIcons,
      for: (location, eventCount) => {
        const active = location.id === selectedId;
        const cacheKey = `${location.id}:${eventCount}:${active}`;

        if (!cache.has(cacheKey)) {
          cache.set(
            cacheKey,
            buildMarkerIcon(L, location, { eventCount, active })
          );
        }

        return cache.get(cacheKey);
      }
    };
  }, [selectedId]);

  const categories = meta?.categories || [];

  // The pace behind the fallback estimate is the server's, so the sentence and
  // the number can never disagree.
  const paceKmh = meta?.routing?.paceKmh || 4.8;

  if (loading) {
    return (
      <div className="app-page">
        <Navbar />
        <div className="page-container space-y-6 py-10">
          <Skeleton className="h-10 w-64" />
          <Skeleton className="h-12 w-full" />
          <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_380px]">
            <Skeleton className="h-[60vh] w-full rounded-3xl" />
            <div className="space-y-4">
              <Skeleton className="h-40 w-full rounded-3xl" />
              <Skeleton className="h-40 w-full rounded-3xl" />
            </div>
          </div>
        </div>
      </div>
    );
  }

  if (error && !feed) {
    return (
      <div className="app-page">
        <Navbar />
        <div className="page-container py-16">
          <EmptyState
            icon={AlertTriangle}
            title="The map could not be loaded"
            message={error}
            actionLabel="Try again"
            onAction={() => load()}
          />
        </div>
        {toast && (
          <Toast
            message={toast.message}
            type={toast.type}
            onClose={() => setToast(null)}
          />
        )}
      </div>
    );
  }

  return (
    <div className="app-page">
      <Navbar />
      <div className="page-container py-8">
        {/* ==================================================
            HEADER
        ================================================== */}
        <div className="mb-6 flex flex-wrap items-start justify-between gap-4">
          <div>
            <p className="eyebrow">Campus</p>
            <h1 className="display-title">Campus map</h1>
            <p className="section-copy mt-1 max-w-2xl">
              Every mapped building, ground and facility, with the events
              happening in them. Click a marker for details, or pick two places
              for walking directions.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-4">
            <CountStat label="places" value={filteredLocations.length} tone="brand" />
            <CountStat label="events here" value={matchingEventCount} />

            <button
              type="button"
              className="btn-secondary"
              onClick={() => load({ quiet: true })}
              disabled={refreshing}
            >
              <RefreshCw size={16} className={refreshing ? 'animate-spin' : ''} />
              Refresh
            </button>
          </div>
        </div>

        {/* ==================================================
            CONTROLS
        ================================================== */}
        <div className="app-card mb-6 space-y-4">
          <div className="flex flex-col gap-4 lg:flex-row lg:items-center">
            <div className="relative flex-1">
              <Search
                size={18}
                className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-slate-400"
              />
              <input
                className="field pl-12"
                type="search"
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                placeholder="Search buildings, facilities, clubs or events"
                aria-label="Search the campus map"
              />
              {search && (
                <button
                  type="button"
                  onClick={() => setSearch('')}
                  className="absolute right-3 top-1/2 -translate-y-1/2 rounded-full p-1 text-slate-400 hover:bg-slate-100"
                  aria-label="Clear the search"
                >
                  <X size={16} />
                </button>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <select
                className="field w-auto min-w-[13rem]"
                value={category}
                onChange={(event) => setCategory(event.target.value)}
                aria-label="Filter by category"
              >
                <option value="all">All categories</option>
                {categories.map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.label}
                  </option>
                ))}
              </select>

              <button
                type="button"
                className={`btn-soft ${routeMode ? 'ring-2 ring-[#145f82]' : ''}`}
                onClick={() => (routeMode ? resetRoute() : setRouteMode(true))}
              >
                <Navigation size={16} />
                {routeMode ? 'Exit directions' : 'Walking directions'}
              </button>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {SCOPES.map((item) => (
              <button
                key={item.id}
                type="button"
                className={`filter-pill ${scope === item.id ? 'filter-pill-active' : ''}`}
                onClick={() => setScope(item.id)}
              >
                {item.label}
              </button>
            ))}

            <span className="mx-1 hidden h-6 w-px bg-slate-200 sm:block" />

            {TIME_FILTERS.map((item) => (
              <button
                key={item.id}
                type="button"
                className={`filter-pill ${
                  timeFilter === item.id ? 'filter-pill-active' : ''
                }`}
                onClick={() => setTimeFilter(item.id)}
              >
                {item.label}
              </button>
            ))}
          </div>

          {locations.length > 0 && (
            <div className="flex flex-wrap items-center gap-3 text-xs font-semibold text-slate-500">
              <button
                type="button"
                className="inline-flex items-center gap-1 hover:text-[#145f82]"
                onClick={() => setShowLegend((value) => !value)}
              >
                <Layers size={14} />
                {showLegend ? 'Hide legend' : 'Show legend'}
              </button>
              <button
                type="button"
                className="inline-flex items-center gap-1 hover:text-[#145f82]"
                onClick={() =>
                  nextCommand({
                    type: 'bounds',
                    bounds: feed?.bounds || WORLD_BOUNDS
                  })
                }
              >
                <Crosshair size={14} />
                Fit the whole campus
              </button>
            </div>
          )}

          {showLegend && (
            <div className="flex flex-wrap gap-x-5 gap-y-2 rounded-2xl bg-slate-50 p-4">
              {(categories.length ? categories : []).map((item) => (
                <span
                  key={item.id}
                  className="flex items-center gap-2 text-xs font-bold text-slate-600"
                >
                  <span
                    className="inline-block h-3 w-3 rounded-full"
                    style={{ background: categoryStyle(item.id).color }}
                  />
                  {item.label}
                </span>
              ))}
            </div>
          )}
        </div>

        {/* ==================================================
            DIRECTIONS BANNER
        ================================================== */}
        {routeMode && (
          <div className="app-card mb-6 space-y-4 border-[#bcddeb] bg-[#e8f5fb]">
            <div className="flex flex-wrap items-center gap-3">
              <span className="icon-tile h-10 w-10">
                <RouteIcon size={18} />
              </span>

              <div className="min-w-[12rem] flex-1">
                <label className="field-label" htmlFor="campus-route-origin">
                  Start
                </label>
                <select
                  id="campus-route-origin"
                  className="field"
                  value={origin?.kind === 'location' ? origin.id : ''}
                  onChange={choosePoint(setOrigin)}
                >
                  <option value="">
                    {origin && origin.kind === 'point'
                      ? `Map point ${origin.name}`
                      : 'Choose a place, or click the map'}
                  </option>
                  {filteredLocations.map((location) => (
                    <option key={location.id} value={location.id}>
                      {location.name}
                    </option>
                  ))}
                </select>
              </div>

              <div className="min-w-[12rem] flex-1">
                <label className="field-label" htmlFor="campus-route-destination">
                  Destination
                </label>
                <select
                  id="campus-route-destination"
                  className="field"
                  value={destination?.kind === 'location' ? destination.id : ''}
                  onChange={choosePoint(setDestination)}
                >
                  <option value="">
                    {destination && destination.kind === 'point'
                      ? `Map point ${destination.name}`
                      : 'Choose a place, or click the map'}
                  </option>
                  {filteredLocations.map((location) => (
                    <option key={location.id} value={location.id}>
                      {location.name}
                    </option>
                  ))}
                </select>
              </div>

              <button
                type="button"
                className="btn-secondary self-end"
                onClick={resetRoute}
              >
                <X size={16} />
                Clear
              </button>
            </div>

            <p className="text-xs font-semibold text-slate-600">
              <MousePointerClick size={13} className="mr-1 inline-block" />
              {!origin
                ? 'Click anywhere on the map to drop your starting point, or pick a place from Start.'
                : !destination
                  ? 'Now click the destination. The route is measured by a pedestrian routing service, never estimated.'
                  : routeBusy
                    ? 'Fetching the walking route...'
                    : routeResult?.routed
                      ? `Walking route from ${origin.name} to ${destination.name}.`
                      : 'No walking route could be fetched, so the figures below are labelled as straight-line only.'}
            </p>

            {routeError && (
              <p className="text-sm font-bold text-red-700">{routeError}</p>
            )}

            {routeBusy && <Skeleton className="h-16 w-full" />}

            {routeResult && !routeBusy && (
              <div className="grid gap-3 sm:grid-cols-3">
                {routeResult.routed ? (
                  <>
                    <div className="rounded-2xl bg-white p-4">
                      <p className="text-xs font-bold uppercase text-slate-500">
                        Walk
                      </p>
                      <p className="text-2xl font-black text-[#073c57]">
                        {formatDistance(routeResult.route.distanceMeters)}
                      </p>
                    </div>
                    <div className="rounded-2xl bg-white p-4">
                      <p className="text-xs font-bold uppercase text-slate-500">
                        Time on foot
                      </p>
                      <p className="text-2xl font-black text-[#073c57]">
                        {formatDuration(routeResult.route.durationSeconds)}
                      </p>
                    </div>
                    <div className="rounded-2xl bg-white p-4 text-xs font-semibold text-slate-600">
                      <p className="text-xs font-bold uppercase text-slate-500">
                        Measured by
                      </p>
                      <p>{routeResult.provider}</p>
                      <p className="mt-1">
                        Straight line between the two points:{' '}
                        {formatDistance(routeResult.straightLine.distanceMeters)}
                      </p>
                    </div>
                  </>
                ) : (
                  <div className="rounded-2xl bg-white p-4 sm:col-span-2">
                    <p className="flex items-center gap-2 text-sm font-black text-[#073c57]">
                      <Info size={16} />
                      {routeResult.message}
                    </p>
                    {routeResult.straightLine && (
                      <p className="mt-2 text-sm font-semibold text-slate-600">
                        Straight-line distance:{' '}
                        {formatDistance(routeResult.straightLine.distanceMeters)}
                        {routeResult.straightLine.estimatedMinutes
                          ? ` · about ${routeResult.straightLine.estimatedMinutes} min at the usual ${paceKmh} km/h pace (an estimate, not a measured walk)`
                          : ''}
                      </p>
                    )}
                    {routeResult.straightLine?.basis && (
                      <p className="mt-1 text-xs text-slate-500">
                        {routeResult.straightLine.basis}
                      </p>
                    )}
                  </div>
                )}

                {routeResult.external && (
                  <div className="flex flex-col gap-2 rounded-2xl bg-white p-4">
                    <p className="text-xs font-bold uppercase text-slate-500">
                      Navigate with
                    </p>
                    <a
                      className="text-sm font-bold text-[#145f82] hover:underline"
                      href={routeResult.external.google}
                      target="_blank"
                      rel="noreferrer"
                    >
                      <ExternalLink size={13} className="mr-1 inline-block" />
                      Google Maps
                    </a>
                    <a
                      className="text-sm font-bold text-[#145f82] hover:underline"
                      href={routeResult.external.osm}
                      target="_blank"
                      rel="noreferrer"
                    >
                      <ExternalLink size={13} className="mr-1 inline-block" />
                      OpenStreetMap
                    </a>
                    <a
                      className="text-sm font-bold text-[#145f82] hover:underline"
                      href={routeResult.external.apple}
                      target="_blank"
                      rel="noreferrer"
                    >
                      <ExternalLink size={13} className="mr-1 inline-block" />
                      Apple Maps
                    </a>
                  </div>
                )}
              </div>
            )}
          </div>
        )}

        {/* ==================================================
            MAP + PANEL
        ================================================== */}
        <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_380px]">
          <div className="app-card relative overflow-hidden p-0">
            {locations.length === 0 ? (
              <div className="flex min-h-[60vh] items-center justify-center p-8">
                <EmptyState
                  icon={Building2}
                  title="No campus locations yet"
                  message="The map draws from the locations stored in the database, and none exist yet. Nothing is faked, so the campus appears as soon as an administrator maps it."
                  actionLabel={isAdmin ? 'Add the first location' : undefined}
                  onAction={
                    isAdmin ? () => navigate('/admin?tab=campus') : undefined
                  }
                />
              </div>
            ) : (
              <div className="relative">
                <MapContainer
                  center={WORLD_VIEW[0]}
                  zoom={WORLD_VIEW[1]}
                  scrollWheelZoom
                  zoomControl
                  style={{ height: '60vh', width: '100%' }}
                  className="campus-map"
                >
                  <TileLayer url={TILE_URL} attribution={TILE_ATTRIBUTION} />
                  <ScaleControl position="bottomleft" imperial={false} />
                  <MapEffects
                    command={command}
                    onClick={handleMapClick}
                    clickEnabled={routeMode}
                  />

                  {filteredLocations.map((location) => (
                    <Marker
                      key={location.id}
                      position={[location.latitude, location.longitude]}
                      icon={icons.for(
                        location,
                        (eventsByLocation.get(location.id) || []).length
                      )}
                      title={location.name}
                      alt={`${location.name} - ${categoryLabel(categories, location.category)}`}
                      eventHandlers={{
                        click: () => handleMarkerClick(location)
                      }}
                    />
                  ))}

                  {origin && (
                    <Marker
                      position={[origin.latitude, origin.longitude]}
                      icon={icons.routeIcons.start}
                      title="Start"
                      interactive={false}
                    />
                  )}

                  {destination && (
                    <Marker
                      position={[destination.latitude, destination.longitude]}
                      icon={icons.routeIcons.end}
                      title="Destination"
                      interactive={false}
                    />
                  )}

                  {routeResult?.routed && (
                    <Polyline
                      positions={routeResult.route.geometry}
                      pathOptions={{
                        color: '#145f82',
                        weight: 5,
                        opacity: 0.85
                      }}
                    />
                  )}
                </MapContainer>

                {routeMode && (
                  <div className="pointer-events-none absolute left-1/2 top-3 z-[500] -translate-x-1/2 rounded-full bg-[#073c57] px-4 py-2 text-xs font-bold text-white shadow-lg">
                    Directions mode - click the map to set points
                  </div>
                )}
              </div>
            )}
          </div>

          <div className="space-y-4">
            {/* ---------- SELECTED PLACE ---------- */}
            {selected ? (
              <div className="app-card space-y-4">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <span
                      className="chip"
                      style={{
                        borderColor: categoryStyle(selected.category).color,
                        color: categoryStyle(selected.category).color
                      }}
                    >
                      {categoryLabel(categories, selected.category)}
                    </span>
                    <h2 className="mt-2 text-2xl font-black leading-tight text-black">
                      {selected.name}
                    </h2>
                    {selected.code && (
                      <p className="text-xs font-bold uppercase tracking-wide text-slate-500">
                        {selected.code}
                      </p>
                    )}
                  </div>

                  <button
                    type="button"
                    onClick={() => setSelectedId(null)}
                    className="rounded-full p-1 text-slate-400 hover:bg-slate-100"
                    aria-label="Close the place details"
                  >
                    <X size={18} />
                  </button>
                </div>

                {selected.image && (
                  <img
                    src={selected.image}
                    alt={selected.name}
                    className="max-h-52 w-full rounded-2xl object-cover"
                  />
                )}

                {selected.description && (
                  <p className="text-sm leading-6 text-slate-600">
                    {selected.description}
                  </p>
                )}

                <div className="flex flex-wrap items-center gap-3 text-xs font-semibold text-slate-500">
                  <span>
                    {selected.latitude.toFixed(5)}, {selected.longitude.toFixed(5)}
                  </span>
                  <button
                    type="button"
                    className="inline-flex items-center gap-1 text-[#145f82] hover:underline"
                    onClick={() => startDirectionsTo(selected)}
                  >
                    <Navigation size={13} />
                    Directions here
                  </button>
                </div>

                {(selected.facilities || []).length > 0 && (
                  <div>
                    <p className="field-label">Facilities</p>
                    <div className="flex flex-wrap gap-2">
                      {selected.facilities.map((facility) => (
                        <span key={facility} className="chip">
                          {facility}
                        </span>
                      ))}
                    </div>
                  </div>
                )}

                {(selected.clubs || []).length > 0 && (
                  <div>
                    <p className="field-label">Clubs based here</p>
                    <div className="flex flex-wrap gap-2">
                      {selected.clubs.map((club) => (
                        <span key={club.id} className="chip">
                          <Users size={12} className="mr-1" />
                          {club.clubName}
                        </span>
                      ))}
                    </div>
                  </div>
                )}

                <div>
                  <div className="mb-2 flex items-center justify-between">
                    <p className="field-label mb-0">
                      Events
                      {timeFilter !== 'any' && (
                        <span className="ml-1 text-xs font-semibold text-slate-400">
                          ({TIME_FILTERS.find((item) => item.id === timeFilter)?.label})
                        </span>
                      )}
                    </p>
                    <span className="text-xs font-bold text-slate-500">
                      {eventsAtSelected.length}
                    </span>
                  </div>

                  {eventsAtSelected.length === 0 ? (
                    <p className="rounded-2xl bg-slate-50 p-4 text-sm text-slate-500">
                      Nothing scheduled here in the selected window.
                    </p>
                  ) : (
                    <div className="space-y-3">
                      {eventsAtSelected.map((event) => (
                        <div
                          key={event.id}
                          className="rounded-2xl border border-slate-200 p-4"
                        >
                          <div className="flex flex-wrap items-center gap-2">
                            <StatusChip status={event.status} />
                            <span className="chip">{event.category}</span>
                          </div>

                          <h3 className="mt-2 text-base font-black leading-snug text-black">
                            {event.title}
                          </h3>

                          {event.club && (
                            <p className="text-sm font-bold text-[#145f82]">
                              {event.club.clubName}
                            </p>
                          )}

                          <p className="mt-2 flex items-start gap-2 text-sm text-slate-600">
                            <CalendarDays size={15} className="mt-0.5 shrink-0" />
                            {formatDateTimeRange(event.date, event.endDate)}
                          </p>

                          {event.locationText &&
                            event.locationText !== selected.name && (
                              <p className="mt-1 flex items-start gap-2 text-sm text-slate-600">
                                <Locate size={15} className="mt-0.5 shrink-0" />
                                {event.locationText}
                              </p>
                            )}

                          {event.description && (
                            <p className="mt-2 line-clamp-3 text-sm leading-6 text-slate-600">
                              {event.description}
                            </p>
                          )}

                          <p className="mt-2 flex items-center gap-2 text-xs font-bold text-slate-500">
                            <Ticket size={14} />
                            {event.registeredCount}/{event.capacity} registered
                            {event.spotsLeft === 0 && ' · full'}
                            {event.isRegistered && ' · you are going'}
                          </p>

                          <div className="mt-3 flex flex-wrap gap-2">
                            {event.status === 'upcoming' && (
                              <button
                                type="button"
                                className={
                                  event.isRegistered
                                    ? 'btn-secondary'
                                    : 'btn-primary'
                                }
                                onClick={() => toggleRegistration(event)}
                                disabled={
                                  busyEventId === event.id ||
                                  (!event.isRegistered && event.spotsLeft === 0)
                                }
                              >
                                {busyEventId === event.id
                                  ? 'Working...'
                                  : event.isRegistered
                                    ? 'Cancel seat'
                                    : event.spotsLeft === 0
                                      ? 'Full'
                                      : 'Register'}
                              </button>
                            )}

                            <Link className="btn-soft" to="/events">
                              View event
                              <ChevronRight size={14} />
                            </Link>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            ) : (
              /* ---------- BROWSE LIST ---------- */
              <div className="app-card space-y-3">
                <div className="flex items-center justify-between">
                  <h2 className="text-lg font-black text-black">Places</h2>
                  <span className="text-xs font-bold text-slate-500">
                    {filteredLocations.length} of {locations.length}
                  </span>
                </div>

                {searchResults?.events?.length > 0 && (
                  <div className="space-y-2">
                    <p className="field-label">Matching events</p>
                    {searchResults.events.map((event) => (
                      <button
                        key={event.id}
                        type="button"
                        className="flex w-full items-start gap-3 rounded-2xl border border-slate-200 p-3 text-left hover:border-[#bcddeb] hover:bg-[#e8f5fb]"
                        onClick={() => {
                          const place = locations.find(
                            (item) => item.id === event.locationId
                          );
                          if (place) focusLocation(place, 17);
                        }}
                      >
                        <CalendarDays
                          size={16}
                          className="mt-0.5 shrink-0 text-[#145f82]"
                        />
                        <span>
                          <span className="block text-sm font-black text-black">
                            {event.title}
                          </span>
                          <span className="block text-xs text-slate-500">
                            {event.locationName || event.locationText} ·{' '}
                            {formatDateTimeRange(event.date, event.endDate)}
                          </span>
                        </span>
                      </button>
                    ))}
                  </div>
                )}

                {filteredLocations.length === 0 ? (
                  <EmptyState
                    icon={Search}
                    title="Nothing matches those filters"
                    message="Try a different category, a wider time window, or clear the search."
                    actionLabel="Clear filters"
                    onAction={() => {
                      setSearch('');
                      setScope('all');
                      setCategory('all');
                      setTimeFilter('any');
                    }}
                  />
                ) : (
                  <div className="space-y-2">
                    {filteredLocations.map((location) => {
                      const here = eventsByLocation.get(location.id) || [];
                      const style = categoryStyle(location.category);

                      return (
                        <button
                          key={location.id}
                          type="button"
                          className="flex w-full items-center gap-3 rounded-2xl border border-slate-200 p-3 text-left transition hover:border-[#bcddeb] hover:bg-[#e8f5fb]"
                          onClick={() => handleMarkerClick(location)}
                        >
                          <span
                            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl text-[10px] font-black text-white"
                            style={{ background: style.color }}
                          >
                            {style.tag}
                          </span>

                          <span className="min-w-0 flex-1">
                            <span className="block truncate text-sm font-black text-black">
                              {location.name}
                            </span>
                            <span className="block truncate text-xs text-slate-500">
                              {categoryLabel(categories, location.category)}
                              {location.clubs?.length
                                ? ` · ${location.clubs.length} club${location.clubs.length > 1 ? 's' : ''}`
                                : ''}
                            </span>
                          </span>

                          {here.length > 0 && (
                            <span className="chip whitespace-nowrap">
                              {here.length} event{here.length > 1 ? 's' : ''}
                            </span>
                          )}
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            )}

            {/* ---------- UNPLACED EVENTS (ADMIN) ---------- */}
            {isAdmin && feed?.unplacedEvents?.length > 0 && (
              <div className="app-card space-y-3 border-amber-200 bg-amber-50">
                <p className="flex items-start gap-2 text-sm font-black text-amber-900">
                  <AlertTriangle size={16} className="mt-0.5 shrink-0" />
                  {feed.counts?.unplacedEvents} upcoming event
                  {feed.counts?.unplacedEvents === 1 ? '' : 's'} have no mapped
                  venue
                </p>
                <p className="text-xs leading-5 text-amber-900/80">
                  These are real events with a venue that does not match any
                  mapped place, so they cannot be shown honestly. Assign them
                  from the Campus map tab of the admin panel.
                </p>
                <div className="space-y-2">
                  {feed.unplacedEvents.slice(0, 4).map((event) => (
                    <div
                      key={event.id}
                      className="rounded-xl bg-white/80 p-3 text-xs font-semibold text-slate-700"
                    >
                      <span className="block text-sm font-black text-black">
                        {event.title}
                      </span>
                      {event.locationText || 'No venue written'}
                    </div>
                  ))}
                </div>
                <Link className="btn-primary" to="/admin?tab=campus">
                  Open venue queue
                  <ChevronRight size={15} />
                </Link>
              </div>
            )}
          </div>
        </div>
      </div>

      {toast && (
        <Toast
          message={toast.message}
          type={toast.type}
          onClose={() => setToast(null)}
        />
      )}
    </div>
  );
};

export default CampusMap;
