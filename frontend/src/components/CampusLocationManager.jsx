import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import {
  MapContainer,
  Marker,
  TileLayer,
  useMap,
  useMapEvents
} from 'react-leaflet';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';

import {
  AlertTriangle,
  CalendarDays,
  Check,
  Eye,
  EyeOff,
  ImagePlus,
  Link2,
  Loader2,
  LocateFixed,
  MousePointerClick,
  Pin,
  Plus,
  RefreshCw,
  Save,
  Search,
  Trash2,
  X
} from 'lucide-react';

import { campusAPI } from '../services/api';

import { categoryStyle, formatDateTimeRange } from '../utils/campusMap';

import {
  MAX_UPLOAD_BYTES,
  downscaleImage,
  isSupportedImage
} from '../utils/imageUpload';

const TILE_URL = 'https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png';
const TILE_ATTRIBUTION =
  '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> ' +
  'contributors';

// The picker opens here unless a saved point can be loaded, because inventing a
// campus centre in a component file is the same fabrication the map page avoids.
// CAMPUS_MAP_CENTER reaches this form through the map page's meta endpoint only
// as a zoom hint, so the fallback stays a neutral world view.
const OPENING_CENTER = [20, 0];
const OPENING_ZOOM = 2;

const BLANK_FORM = {
  name: '',
  code: '',
  category: 'academic_building',
  description: '',
  latitude: '',
  longitude: '',
  image: '',
  facilities: '',
  clubs: [],
  visible: true
};

const Spinner = () => (
  <Loader2 size={16} className="animate-spin" aria-hidden="true" />
);

const ErrorNote = ({ children }) =>
  children ? (
    <p className="mt-1 text-xs font-bold text-red-600" role="alert">
      {children}
    </p>
  ) : null;

const coordText = (value) =>
  Number.isFinite(Number(value)) ? Number(value).toFixed(5) : 'not set';

// -----------------------------------------------------
// COORDINATE PICKER MAP
// -----------------------------------------------------

const pickIcon = L.divIcon({
  className: 'campus-pin-wrap',
  html: '<span class="campus-pin" style="--pin:#073c57"><i>AT</i></span>',
  iconSize: [40, 46],
  iconAnchor: [20, 44],
  popupAnchor: [0, -42]
});

const PickerMap = ({ value, onChange }) => {
  const instance = useRef(null);

  const lat = Number(value.latitude);
  const lng = Number(value.longitude);
  const hasPoint =
    value.latitude !== '' &&
    value.longitude !== '' &&
    Number.isFinite(lat) &&
    Number.isFinite(lng);

  // The click handler lives in a child so it can reach the map. Clicking writes
  // both coordinates into the form - nobody has to type anything, though the
  // boxes stay editable for a figure copied out of a survey sheet.
  const Bridge = () => {
    instance.current = useMap();

    useMapEvents({
      click: (event) => {
        onChange({
          latitude: event.latlng.lat.toFixed(7),
          longitude: event.latlng.lng.toFixed(7)
        });
      }
    });

    return null;
  };

  return (
    <div className="space-y-2">
      <div className="relative">
        <MapContainer
          center={hasPoint ? [lat, lng] : OPENING_CENTER}
          zoom={hasPoint ? 17 : OPENING_ZOOM}
          scrollWheelZoom
          style={{ height: '320px' }}
          className="campus-map rounded-2xl"
        >
          <TileLayer url={TILE_URL} attribution={TILE_ATTRIBUTION} />
          <Bridge />
          {hasPoint && <Marker position={[lat, lng]} icon={pickIcon} />}
        </MapContainer>

        <div className="pointer-events-none absolute right-3 top-3 z-[500] rounded-full border border-slate-200 bg-white/95 px-3 py-1.5 text-[11px] font-bold text-slate-700 shadow-sm">
          {hasPoint
            ? `${lat.toFixed(5)}, ${lng.toFixed(5)}`
            : 'Click the map to set the point'}
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={() =>
            hasPoint &&
            instance.current?.flyTo([lat, lng], 17, { duration: 0.5 })
          }
          disabled={!hasPoint}
          className="btn-soft flex items-center gap-2 text-xs"
        >
          <LocateFixed size={15} />
          Re-centre on the point
        </button>

        <button
          type="button"
          onClick={() => onChange({ latitude: '', longitude: '' })}
          disabled={!hasPoint}
          className="btn-secondary flex items-center gap-2 text-xs"
        >
          <X size={15} />
          Clear point
        </button>

        <span className="flex items-center gap-1.5 text-xs text-slate-500">
          <MousePointerClick size={14} />
          A click fills both coordinate boxes.
        </span>
      </div>
    </div>
  );
};

// -----------------------------------------------------
// LOCATION FORM
// -----------------------------------------------------

const LocationForm = ({
  meta,
  clubs,
  editing,
  form,
  setForm,
  fieldError,
  setFieldError,
  saving,
  onSubmit,
  onCancel
}) => {
  const fileInput = useRef(null);
  const [imageBusy, setImageBusy] = useState(false);
  const [imageNote, setImageNote] = useState('');

  const limits = meta?.limits || {};

  const set = useCallback(
    (patch) => {
      setForm((current) => ({ ...current, ...patch }));

      // A stale red message under a field the user has just corrected is worse
      // than no message at all.
      setFieldError((current) => {
        const next = { ...current };

        Object.keys(patch).forEach((key) => {
          if (key in BLANK_FORM) next[key] = '';
        });

        return next;
      });
    },
    [setForm, setFieldError]
  );

  const toggleClub = (id) => {
    setForm((current) => ({
      ...current,
      clubs: current.clubs.includes(id)
        ? current.clubs.filter((item) => item !== id)
        : [...current.clubs, id]
    }));
  };

  const handleImage = async (event) => {
    const file = event.target.files?.[0];
    event.target.value = '';

    if (!file) return;

    if (!isSupportedImage(file)) {
      setImageNote('Choose a PNG, JPG or WEBP file.');
      return;
    }

    if (file.size > MAX_UPLOAD_BYTES) {
      setImageNote('That image is over 8 MB. Pick a smaller one.');
      return;
    }

    setImageBusy(true);
    setImageNote('');

    try {
      // 900 px reads cleanly in the location panel and keeps the data URL well
      // inside the API body limit.
      const dataUrl = await downscaleImage(file, 900);

      setForm((current) => ({ ...current, image: dataUrl }));
      setImageNote('Image ready. Save to store it.');
    } catch (error) {
      setImageNote(error.message || 'Could not read that image.');
    } finally {
      setImageBusy(false);
    }
  };

  return (
    <form
      onSubmit={onSubmit}
      className="app-card space-y-5"
      aria-label={editing ? 'Edit location' : 'Add location'}
    >
      <div className="flex items-start justify-between gap-4">
        <div>
          <h3 className="text-lg font-extrabold">
            {editing ? `Edit ${editing.name}` : 'Add a campus location'}
          </h3>
          <p className="mt-1 text-sm text-slate-500">
            {meta?.coordinateHint ||
              'Enter a latitude between -90 and 90 and a longitude between -180 and 180.'}
          </p>
        </div>

        <button
          type="button"
          onClick={onCancel}
          className="icon-tile"
          aria-label="Close the form"
        >
          <X size={18} />
        </button>
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <div>
          <label className="field-label" htmlFor="campus-name">
            Name
          </label>
          <input
            id="campus-name"
            className="field mt-1"
            value={form.name}
            maxLength={limits.nameMax || 120}
            placeholder="Central Library"
            onChange={(event) => set({ name: event.target.value })}
            autoComplete="off"
          />
          <ErrorNote>{fieldError.name}</ErrorNote>
          <p className="mt-1 text-xs text-slate-500">
            Names are unique: an event venue is matched to a place by this text
            when no explicit link exists.
          </p>
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <label className="field-label" htmlFor="campus-code">
              Short code
            </label>
            <input
              id="campus-code"
              className="field mt-1"
              value={form.code}
              maxLength={limits.codeMax || 40}
              placeholder="LIB"
              onChange={(event) => set({ code: event.target.value })}
              autoComplete="off"
            />
            <ErrorNote>{fieldError.code}</ErrorNote>
            <p className="mt-1 text-xs text-slate-500">
              Printed on the marker. Four characters fit.
            </p>
          </div>

          <div>
            <label className="field-label" htmlFor="campus-category">
              Category
            </label>
            <select
              id="campus-category"
              className="field mt-1"
              value={form.category}
              onChange={(event) => set({ category: event.target.value })}
            >
              {(meta?.categories || []).map((category) => (
                <option key={category.id} value={category.id}>
                  {category.label}
                </option>
              ))}
            </select>
          </div>
        </div>
      </div>

      <div>
        <div className="flex items-end justify-between gap-3">
          <label className="field-label mb-0" htmlFor="campus-description">
            Description
          </label>
          <span className="text-xs font-semibold text-slate-500">
            {form.description.length}/{limits.descriptionMax || 1000}
          </span>
        </div>
        <textarea
          id="campus-description"
          rows={3}
          className="field mt-1 resize-y"
          value={form.description}
          maxLength={limits.descriptionMax || 1000}
          placeholder="What is here, who uses it, what a visitor should know."
          onChange={(event) => set({ description: event.target.value })}
        />
        <ErrorNote>{fieldError.description}</ErrorNote>
      </div>

      <div>
        <span className="field-label">Where it is</span>

        <div className="grid gap-3 sm:grid-cols-2">
          <input
            className="field mt-1"
            inputMode="decimal"
            value={form.latitude}
            placeholder="Latitude"
            aria-label="Latitude"
            onChange={(event) => set({ latitude: event.target.value })}
          />
          <input
            className="field mt-1"
            inputMode="decimal"
            value={form.longitude}
            placeholder="Longitude"
            aria-label="Longitude"
            onChange={(event) => set({ longitude: event.target.value })}
          />
        </div>
        <ErrorNote>{fieldError.latitude}</ErrorNote>

        {/* Keyed by the record so switching between places re-centres the map
            instead of leaving it where the last one was dropped. */}
        <div className="mt-3">
          <PickerMap
            key={editing?.id || 'new'}
            value={{ latitude: form.latitude, longitude: form.longitude }}
            onChange={set}
          />
        </div>
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <div>
          <span className="field-label">Photo</span>

          <div className="mt-2 flex items-center gap-3">
            <div className="flex h-20 w-28 shrink-0 items-center justify-center overflow-hidden rounded-xl border border-dashed border-slate-300 bg-slate-50">
              {form.image ? (
                <img
                  src={form.image}
                  alt="Selected"
                  className="h-full w-full object-cover"
                />
              ) : (
                <ImagePlus size={20} className="text-slate-400" />
              )}
            </div>

            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => fileInput.current?.click()}
                disabled={imageBusy}
                className="btn-secondary flex items-center gap-2 text-xs"
              >
                {imageBusy ? <Spinner /> : <ImagePlus size={15} />}
                Choose image
              </button>

              {form.image && (
                <button
                  type="button"
                  onClick={() => set({ image: '' })}
                  className="btn-danger text-xs"
                >
                  Remove
                </button>
              )}
            </div>

            <input
              ref={fileInput}
              type="file"
              accept="image/png,image/jpeg,image/webp"
              className="hidden"
              onChange={handleImage}
            />
          </div>

          {imageNote && <p className="mt-2 text-xs text-slate-500">{imageNote}</p>}
          <ErrorNote>{fieldError.image}</ErrorNote>
        </div>

        <div>
          <label className="field-label" htmlFor="campus-facilities">
            Facilities
          </label>
          <input
            id="campus-facilities"
            className="field mt-1"
            value={form.facilities}
            placeholder="Reading rooms, Printing, Wi-Fi"
            onChange={(event) => set({ facilities: event.target.value })}
          />
          <ErrorNote>{fieldError.facilities}</ErrorNote>
          <p className="mt-1 text-xs text-slate-500">
            Comma separated. Duplicates are dropped.
          </p>
        </div>
      </div>

      {clubs.length > 0 && (
        <div>
          <span className="field-label">Clubs based here</span>
          <p className="mt-1 text-xs text-slate-500">
            List only clubs that actually meet here. The location panel shows
            them to students.
          </p>

          <div className="mt-2 max-h-44 overflow-y-auto rounded-2xl border border-slate-200 p-3">
            <div className="grid gap-1.5 sm:grid-cols-2">
              {clubs.map((club) => {
                const id = String(club._id || club.id);
                const checked = form.clubs.includes(id);

                return (
                  <label
                    key={id}
                    className={`flex cursor-pointer items-center gap-2 rounded-xl px-2.5 py-2 text-sm font-bold transition ${
                      checked
                        ? 'bg-[#e8f5fb] text-[#145f82]'
                        : 'text-slate-600 hover:bg-slate-50'
                    }`}
                  >
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() => toggleClub(id)}
                      className="h-4 w-4 accent-[#145f82]"
                    />
                    <span className="truncate">{club.clubName || id}</span>
                  </label>
                );
              })}
            </div>
          </div>
          <ErrorNote>{fieldError.clubs}</ErrorNote>
        </div>
      )}

      <label className="flex items-center gap-3 rounded-2xl border border-slate-200 bg-slate-50 px-4 py-3">
        <input
          type="checkbox"
          checked={form.visible}
          onChange={(event) => set({ visible: event.target.checked })}
          className="h-4 w-4 accent-[#145f82]"
        />
        <span className="text-sm font-bold text-slate-700">
          Show on the public map
        </span>
        <span className="text-xs text-slate-500">
          Unchecked keeps the place here for staff and off every student map.
        </span>
      </label>

      <div className="flex flex-wrap gap-3 border-t border-slate-100 pt-4">
        <button
          type="submit"
          disabled={saving}
          className="btn-primary flex items-center gap-2"
        >
          {saving ? <Spinner /> : <Save size={16} />}
          {saving ? 'Saving...' : editing ? 'Save changes' : 'Add location'}
        </button>

        <button
          type="button"
          onClick={onCancel}
          disabled={saving}
          className="btn-secondary"
        >
          Cancel
        </button>
      </div>
    </form>
  );
};

// -----------------------------------------------------
// VENUE QUEUE
// -----------------------------------------------------

const VenueQueue = ({
  queue,
  locations,
  choices,
  setChoice,
  onAssign,
  busyId,
  error
}) => {
  if (!queue.length) {
    return (
      <div className="soft-panel flex items-center gap-3 text-sm font-bold text-emerald-700">
        <Check size={17} />
        Every upcoming event already has a visible place on the map.
      </div>
    );
  }

  return (
    <div className="space-y-3">
      {error && (
        <div
          role="alert"
          className="rounded-2xl border border-red-200 bg-red-50 px-4 py-3 text-sm font-bold text-red-700"
        >
          {error}
        </div>
      )}

      {queue.map((item) => {
        const selected = choices[item.id] ?? item.suggestedLocationId ?? '';

        return (
          <div
            key={item.id}
            className="soft-panel flex flex-col gap-3 lg:flex-row lg:items-end lg:justify-between"
          >
            <div className="min-w-0">
              <p className="truncate text-sm font-extrabold text-slate-900">
                {item.title}
              </p>
              <p className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-500">
                <span className="flex items-center gap-1">
                  <CalendarDays size={13} />
                  {formatDateTimeRange(item.date, item.endDate)}
                </span>
                {item.club?.clubName && <span>· {item.club.clubName}</span>}
                <span className="chip">
                  venue: {item.locationText || 'not recorded'}
                </span>
                {item.offCampus && (
                  <span className="chip">text looks online</span>
                )}
                {item.suggestedLocationId && (
                  <span className="chip border-emerald-200 bg-emerald-50 text-emerald-800">
                    exact name match available
                  </span>
                )}
              </p>
            </div>

            <div className="flex shrink-0 flex-wrap items-end gap-2">
              <div>
                <label
                  className="field-label text-[11px]"
                  htmlFor={`venue-${item.id}`}
                >
                  Place
                </label>
                <select
                  id={`venue-${item.id}`}
                  className="field mt-1 min-w-44 py-2 text-sm"
                  value={selected}
                  onChange={(event) => setChoice(item.id, event.target.value)}
                >
                  <option value="">No place</option>
                  {locations.map((location) => (
                    <option key={location.id} value={location.id}>
                      {location.name}
                      {location.code ? ` (${location.code})` : ''}
                    </option>
                  ))}
                </select>
              </div>

              <button
                type="button"
                disabled={busyId === item.id || !selected}
                onClick={() => onAssign(item, selected)}
                className="btn-primary flex items-center gap-2 text-xs"
              >
                {busyId === item.id ? <Spinner /> : <Pin size={15} />}
                Place on map
              </button>

              {item.currentLocationId && (
                <button
                  type="button"
                  disabled={busyId === item.id}
                  onClick={() => onAssign(item, '')}
                  className="btn-secondary flex items-center gap-1.5 text-xs"
                >
                  <Link2 size={14} className="rotate-45" />
                  Detach
                </button>
              )}
            </div>
          </div>
        );
      })}
    </div>
  );
};

// -----------------------------------------------------
// MANAGER
// -----------------------------------------------------

const CampusLocationManager = ({ clubs = [], onNotify }) => {
  const [meta, setMeta] = useState(null);
  const [locations, setLocations] = useState([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState('');

  const [query, setQuery] = useState('');
  const [showForm, setShowForm] = useState(false);
  const [editing, setEditing] = useState(null);
  const [form, setForm] = useState(BLANK_FORM);
  const [fieldError, setFieldError] = useState({});
  const [saving, setSaving] = useState(false);
  const [confirmId, setConfirmId] = useState('');
  const [busyId, setBusyId] = useState('');

  const [queue, setQueue] = useState([]);
  const [queueLocations, setQueueLocations] = useState([]);
  const [choices, setChoices] = useState({});
  const [queueError, setQueueError] = useState('');
  const [assignBusy, setAssignBusy] = useState('');

  const load = useCallback(
    async ({ quiet = false } = {}) => {
      if (quiet) setRefreshing(true);
      else setLoading(true);

      setError('');

      try {
        const [metaRes, listRes, queueRes] = await Promise.all([
          meta ? Promise.resolve(null) : campusAPI.getMeta(),
          campusAPI.listLocations({ all: 'true' }),
          campusAPI.getVenueQueue()
        ]);

        if (metaRes) setMeta(metaRes.data);
        setLocations(listRes.data.locations || []);
        setQueue(queueRes.data.queue || []);
        setQueueLocations(queueRes.data.locations || []);
        setQueueError('');
      } catch (requestError) {
        setError(
          requestError.response?.data?.message ||
            'The campus locations could not be loaded.'
        );
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [meta]
  );

  useEffect(() => {
    load();
    // Mount only: refresh is explicit so typing in the filter cannot hammer
    // three endpoints per keystroke.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const categoryLabels = useMemo(() => {
    const map = {};

    (meta?.categories || []).forEach((category) => {
      map[category.id] = category.label;
    });

    return map;
  }, [meta]);

  const filtered = useMemo(() => {
    const term = query.trim().toLowerCase();
    if (!term) return locations;

    return locations.filter((location) =>
      [
        location.name,
        location.code,
        categoryLabels[location.category],
        location.description,
        (location.clubs || []).map((club) => club.clubName).join(' '),
        (location.facilities || []).join(' ')
      ]
        .filter(Boolean)
        .join(' ')
        .toLowerCase()
        .includes(term)
    );
  }, [locations, query, categoryLabels]);

  const hiddenCount = useMemo(
    () => locations.filter((location) => !location.visible).length,
    [locations]
  );

  const openCreate = () => {
    setEditing(null);
    setForm(BLANK_FORM);
    setFieldError({});
    setShowForm(true);
  };

  const openEdit = (location) => {
    setEditing(location);
    setForm({
      name: location.name || '',
      code: location.code || '',
      category: location.category || 'academic_building',
      description: location.description || '',
      latitude: location.latitude === null ? '' : String(location.latitude),
      longitude: location.longitude === null ? '' : String(location.longitude),
      image: location.image || '',
      facilities: (location.facilities || []).join(', '),
      clubs: (location.clubs || []).map((club) => String(club.id)),
      visible: location.visible !== false
    });
    setFieldError({});
    setShowForm(true);
  };

  const closeForm = () => {
    setShowForm(false);
    setEditing(null);
    setForm(BLANK_FORM);
    setFieldError({});
  };

  const handleSubmit = async (event) => {
    event.preventDefault();
    setSaving(true);
    setError('');

    const payload = {
      name: form.name,
      code: form.code,
      description: form.description,
      category: form.category,
      latitude: form.latitude === '' ? null : Number(form.latitude),
      longitude: form.longitude === '' ? null : Number(form.longitude),
      image: form.image,
      facilities: form.facilities,
      clubs: form.clubs,
      visible: form.visible
    };

    try {
      const response = editing
        ? await campusAPI.updateLocation(editing.id, payload)
        : await campusAPI.createLocation(payload);

      onNotify?.(response.data.message || 'Location saved', 'success');
      closeForm();
      await load({ quiet: true });
    } catch (requestError) {
      const body = requestError.response?.data;

      if (body?.field) {
        setFieldError((current) => ({
          ...current,
          [body.field]: body.message || 'Please check this field.'
        }));
      }

      setError(body?.message || 'The location could not be saved.');
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (location) => {
    setBusyId(location.id);

    try {
      const response = await campusAPI.removeLocation(location.id);
      onNotify?.(response.data.message || 'Location removed', 'success');
      setConfirmId('');
      await load({ quiet: true });
    } catch (requestError) {
      setError(
        requestError.response?.data?.message ||
          'The location could not be removed.'
      );
    } finally {
      setBusyId('');
    }
  };

  // Partial update: only the visibility flag is sent, so an admin can unpublish
  // a place without re-saving its coordinates.
  const toggleVisibility = async (location) => {
    setBusyId(location.id);
    setError('');

    try {
      const response = await campusAPI.updateLocation(location.id, {
        visible: !location.visible
      });

      onNotify?.(response.data.message || 'Location updated', 'success');
      await load({ quiet: true });
    } catch (requestError) {
      setError(
        requestError.response?.data?.message ||
          'The visibility could not be changed.'
      );
    } finally {
      setBusyId('');
    }
  };

  const loadQueue = useCallback(async () => {
    const response = await campusAPI.getVenueQueue();
    setQueue(response.data.queue || []);
    setQueueLocations(response.data.locations || []);
  }, []);

  const handleAssign = async (item, locationId) => {
    setAssignBusy(item.id);
    setQueueError('');

    try {
      const response = await campusAPI.assignVenue({
        eventId: item.id,
        locationId: locationId || null
      });

      const payload = response.data;

      if (payload.event?.locationVisible === false) {
        onNotify?.(
          `${payload.message} That place is hidden, so the event stays off the ` +
            'map until it is published again.',
          'error'
        );
      } else {
        onNotify?.(payload.message || 'Venue assigned', 'success');
      }

      await loadQueue();
      setChoices((current) => ({ ...current, [item.id]: '' }));
    } catch (requestError) {
      setQueueError(
        requestError.response?.data?.message ||
          'The venue could not be assigned.'
      );
    } finally {
      setAssignBusy('');
    }
  };

  if (loading) {
    return (
      <div className="soft-panel flex items-center gap-3 text-sm font-bold text-slate-600">
        <Spinner />
        Loading campus locations...
      </div>
    );
  }

  return (
    <section className="space-y-6">
      {/* ==================================================
          TOOLBAR
      ================================================== */}

      <div className="app-card flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
        <div>
          <h2 className="flex items-center gap-2 text-xl font-extrabold">
            <Pin size={19} className="text-[#145f82]" />
            Campus locations
          </h2>
          <p className="mt-1 text-sm text-slate-500">
            {locations.length} place{locations.length === 1 ? '' : 's'} stored
            {hiddenCount ? `, ${hiddenCount} hidden from students` : ''}. These
            records are what the public map draws - nothing here is seeded.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="relative">
            <Search
              size={16}
              className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-400"
            />
            <input
              className="field py-2 pl-9 pr-3 text-sm"
              value={query}
              placeholder="Filter places"
              onChange={(event) => setQuery(event.target.value)}
              aria-label="Filter locations by name, category, club or facility"
            />
          </div>

          <button
            type="button"
            onClick={() => load({ quiet: true })}
            disabled={refreshing}
            className="btn-secondary flex items-center gap-2 text-xs"
          >
            <RefreshCw size={15} className={refreshing ? 'animate-spin' : ''} />
            Refresh
          </button>

          <button
            type="button"
            onClick={openCreate}
            className="btn-primary flex items-center gap-2 text-xs"
          >
            <Plus size={16} />
            Add location
          </button>
        </div>
      </div>

      {error && (
        <div
          role="alert"
          className="flex items-start gap-2 rounded-2xl border border-red-200 bg-red-50 px-4 py-3 text-sm font-bold text-red-700"
        >
          <AlertTriangle size={17} className="mt-0.5 shrink-0" />
          <span className="min-w-0 flex-1">{error}</span>
          <button
            type="button"
            onClick={() => setError('')}
            aria-label="Dismiss"
            className="shrink-0 text-red-500 hover:text-red-700"
          >
            <X size={16} />
          </button>
        </div>
      )}

      {showForm && (
        <LocationForm
          meta={meta}
          clubs={clubs}
          editing={editing}
          form={form}
          setForm={setForm}
          fieldError={fieldError}
          setFieldError={setFieldError}
          saving={saving}
          onSubmit={handleSubmit}
          onCancel={closeForm}
        />
      )}

      {/* ==================================================
          TABLE
      ================================================== */}

      <div className="table-shell">
        <table className="w-full text-left text-sm">
          <thead className="bg-slate-50 text-xs uppercase tracking-wide text-slate-500">
            <tr>
              <th className="px-4 py-3">Place</th>
              <th className="px-4 py-3">Category</th>
              <th className="px-4 py-3">Coordinates</th>
              <th className="px-4 py-3">Clubs</th>
              <th className="px-4 py-3">State</th>
              <th className="px-4 py-3 text-right">Actions</th>
            </tr>
          </thead>

          <tbody className="divide-y divide-slate-100">
            {filtered.map((location) => {
              const style = categoryStyle(location.category);

              return (
                <tr key={location.id} className="hover:bg-slate-50">
                  <td className="px-4 py-3">
                    <div className="flex items-center gap-3">
                      <span
                        className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-[10px] font-black text-white"
                        style={{ backgroundColor: style.color }}
                      >
                        {(location.code || style.tag).slice(0, 4)}
                      </span>

                      <div className="min-w-0">
                        <p className="truncate font-extrabold text-slate-900">
                          {location.name}
                        </p>
                        <p className="truncate text-xs text-slate-500">
                          {location.facilities?.length
                            ? location.facilities.slice(0, 3).join(', ')
                            : 'No facilities listed'}
                        </p>
                      </div>
                    </div>
                  </td>

                  <td className="px-4 py-3 text-slate-600">
                    {categoryLabels[location.category] || location.category}
                  </td>

                  <td className="px-4 py-3 font-mono text-xs text-slate-500">
                    {coordText(location.latitude)}, {coordText(location.longitude)}
                  </td>

                  <td className="px-4 py-3 text-slate-600">
                    {location.clubs?.length || 0}
                  </td>

                  <td className="px-4 py-3">
                    <span
                      className={`chip ${
                        location.visible
                          ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                          : 'border-amber-200 bg-amber-50 text-amber-800'
                      }`}
                    >
                      {location.visible ? 'Visible' : 'Hidden'}
                    </span>
                  </td>

                  <td className="px-4 py-3">
                    <div className="flex items-center justify-end gap-2">
                      {confirmId === location.id ? (
                        <div className="flex items-center gap-2">
                          <span className="text-xs font-bold text-slate-600">
                            Remove this place?
                          </span>
                          <button
                            type="button"
                            onClick={() => handleDelete(location)}
                            disabled={busyId === location.id}
                            className="btn-danger flex items-center gap-1.5 px-3 py-1.5 text-xs"
                          >
                            {busyId === location.id ? (
                              <Spinner />
                            ) : (
                              <Trash2 size={14} />
                            )}
                            Confirm
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmId('')}
                            className="btn-secondary px-3 py-1.5 text-xs"
                          >
                            Keep
                          </button>
                        </div>
                      ) : (
                        <>
                          <button
                            type="button"
                            onClick={() => toggleVisibility(location)}
                            disabled={busyId === location.id}
                            title={
                              location.visible
                                ? 'Hide from the student map'
                                : 'Publish to the student map'
                            }
                            className="btn-soft flex items-center gap-1.5 px-3 py-1.5 text-xs"
                          >
                            {location.visible ? (
                              <EyeOff size={14} />
                            ) : (
                              <Eye size={14} />
                            )}
                            {location.visible ? 'Hide' : 'Publish'}
                          </button>

                          <button
                            type="button"
                            onClick={() => openEdit(location)}
                            className="btn-soft px-3 py-1.5 text-xs"
                          >
                            Edit
                          </button>

                          <button
                            type="button"
                            onClick={() => setConfirmId(location.id)}
                            className="btn-secondary flex items-center gap-1.5 px-3 py-1.5 text-xs text-red-600"
                          >
                            <Trash2 size={14} />
                            Delete
                          </button>
                        </>
                      )}
                    </div>
                  </td>
                </tr>
              );
            })}

            {filtered.length === 0 && (
              <tr>
                <td colSpan={6} className="px-4 py-10 text-center">
                  <p className="text-sm font-bold text-slate-600">
                    {locations.length === 0
                      ? 'No campus locations yet.'
                      : 'No place matches that filter.'}
                  </p>
                  <p className="mx-auto mt-2 max-w-md text-xs text-slate-500">
                    {locations.length === 0
                      ? 'Add buildings, halls and grounds with their real ' +
                        'coordinates. Until then the public map opens on an ' +
                        'empty world view instead of invented markers.'
                      : 'Clear the filter to see every stored place.'}
                  </p>
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      {/* ==================================================
          VENUE QUEUE
      ================================================== */}

      <div className="app-card space-y-4">
        <div>
          <h3 className="flex items-center gap-2 text-lg font-extrabold">
            <Link2 size={18} className="text-[#145f82]" />
            Events without a place on the map
          </h3>
          <p className="mt-1 text-sm text-slate-500">
            Upcoming events whose venue text matches no location, or whose place
            is hidden. Choose a building for each one and the map shows the
            event there. A suggested match means the venue text already equals a
            location name exactly - it is offered, never applied by itself.
          </p>
        </div>

        <VenueQueue
          queue={queue}
          locations={queueLocations}
          choices={choices}
          setChoice={(id, value) =>
            setChoices((current) => ({ ...current, [id]: value }))
          }
          onAssign={handleAssign}
          busyId={assignBusy}
          error={queueError}
        />

        {queueLocations.length === 0 && queue.length > 0 && (
          <p className="text-xs text-slate-500">
            There are no visible locations to assign yet. Add and publish a
            place first.
          </p>
        )}
      </div>
    </section>
  );
};

export default CampusLocationManager;
