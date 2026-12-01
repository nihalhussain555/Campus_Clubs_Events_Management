import React, { useEffect, useMemo, useState } from 'react';
import {
  Calendar,
  MapPin,
  Plus,
  Trash2,
  Users,
  Search,
  CheckCircle,
  Clock,
  QrCode,
  Star,
  X
} from 'lucide-react';

import Navbar from '../components/Navbar';
import LoadingScreen from '../components/LoadingScreen';
import Toast from '../components/Toast';
import RegisterEventModal from '../components/RegisterEventModal';
import CheckInTicketModal from '../components/CheckInTicketModal';
import ConfirmDialog from '../components/ConfirmDialog';
import EmptyState from '../components/EmptyState';
import Pagination from '../components/Pagination';
import EventCheckInDesk from '../components/EventCheckInDesk';
import AddToCalendar from '../components/AddToCalendar';
import ExternalEvents from './ExternalEvents';

import { clubAPI, eventAPI, feedbackAPI } from '../services/api';
import { withInstantTimes } from '../utils/eventTime';
import { statusLabel as getEventStatus } from '../utils/eventStatus';
import { ACTIVITY_OPTIONS } from '../utils/activityTypes';


const Events = () => {

  // =====================================================
  // STATE
  // =====================================================

  const [events, setEvents] = useState([]);
  const [clubs, setClubs] = useState([]);

  const [loading, setLoading] = useState(true);

  const [toast, setToast] = useState(null);

  const [selectedEvent, setSelectedEvent] =
    useState(null);

  const [showRegisterModal, setShowRegisterModal] =
    useState(false);

  const [registeringEvent, setRegisteringEvent] =
    useState(false);

  const [actionLoadingIds, setActionLoadingIds] =
    useState([]);

  // Event the student is showing a check-in QR for
  const [checkinTicketEvent, setCheckinTicketEvent] =
    useState(null);

  // Destructive action waiting for confirmation
  const [pendingAction, setPendingAction] =
    useState(null);

  // Event feedback: attended-but-unrated events, the student's own ratings
  // keyed by event, and the rate modal's target.
  const [pendingFeedback, setPendingFeedback] =
    useState([]);

  const [myFeedbackByEvent, setMyFeedbackByEvent] =
    useState({});

  const [rateTarget, setRateTarget] =
    useState(null);

  const [ratingValue, setRatingValue] =
    useState(0);

  const [ratingComment, setRatingComment] =
    useState('');

  const [submittingRating, setSubmittingRating] =
    useState(false);

  const [currentPage, setCurrentPage] =
    useState(1);

  const [showForm, setShowForm] =
    useState(false);

  // Search
  const [search, setSearch] =
    useState('');

  // Filters
  const [statusFilter, setStatusFilter] =
    useState('all');

  const [categoryFilter, setCategoryFilter] =
    useState('all');

  const [clubFilter, setClubFilter] =
    useState('all');

  const [sortBy, setSortBy] =
    useState('date');

  // 'campus' is the original list; 'external' shows off-campus listings.
  const [activeTab, setActiveTab] =
    useState('campus');

  const [formData, setFormData] = useState({
    title: '',
    description: '',
    date: '',
    endDate: '',
    location: '',
    category: 'General',
    club: '',
    activityType: 'event',
    capacity: 120
  });

  const user =
    JSON.parse(localStorage.getItem('user') || '{}');


  // =====================================================
  // FETCH EVENTS
  // =====================================================

  const fetchEvents = async () => {
    try {
      const response =
        await eventAPI.getAllEvents();

      setEvents(
        response.data.events || []
      );
    } catch (error) {
      setToast({
        message:
          error.response?.data?.message ||
          'Error loading events',
        type: 'error'
      });
    } finally {
      setLoading(false);
    }
  };


  // =====================================================
  // FETCH CLUBS
  // =====================================================

  const fetchClubs = async () => {
    try {
      const response =
        await clubAPI.getAllClubs();

      setClubs(
        response.data.clubs || []
      );
    } catch {
      setClubs([]);
    }
  };


  useEffect(() => {
    fetchEvents();
    fetchClubs();
    refreshFeedbackLists();
  }, []);


  // =====================================================
  // EVENT FEEDBACK (1-5 stars, attendance-gated)
  // =====================================================

  const refreshFeedbackLists = () => {
    feedbackAPI
      .pending()
      .then(({ data }) => setPendingFeedback(data.events || []))
      .catch(() => setPendingFeedback([]));

    feedbackAPI
      .mine()
      .then(({ data }) => {
        const map = {};

        for (const f of data.feedback || []) {
          const eventId = String(f.event?._id || f.event);
          map[eventId] = {
            id: f._id,
            rating: f.rating,
            comment: f.comment || ''
          };
        }

        setMyFeedbackByEvent(map);
      })
      .catch(() => setMyFeedbackByEvent({}));
  };

  const openRating = (event) => {
    const existing =
      myFeedbackByEvent[String(event._id || event.id)];

    setRateTarget(event);
    setRatingValue(existing?.rating || 0);
    setRatingComment(existing?.comment || '');
  };

  const submitRating = async () => {
    if (!ratingValue) {
      setToast({
        message: 'Pick a star rating first',
        type: 'info'
      });
      return;
    }

    setSubmittingRating(true);

    try {
      await feedbackAPI.submit({
        eventId: rateTarget._id || rateTarget.id,
        rating: ratingValue,
        comment: ratingComment.trim() || undefined
      });

      setToast({
        message: 'Thanks! Your rating was recorded.',
        type: 'success'
      });

      setMyFeedbackByEvent((map) => ({
        ...map,
        [String(rateTarget._id || rateTarget.id)]: {
          id: null,
          rating: ratingValue,
          comment: ratingComment.trim()
        }
      }));

      setPendingFeedback((list) =>
        list.filter(
          (e) =>
            String(e._id) !== String(rateTarget._id || rateTarget.id)
        )
      );

      setRateTarget(null);
    } catch (err) {
      setToast({
        message:
          err.response?.data?.message ||
          'Could not save your rating. Try again.',
        type: 'error'
      });
    } finally {
      setSubmittingRating(false);
    }
  };


  // =====================================================
  // USER REGISTRATION
  // =====================================================

  const isUserRegistered = (event) => {

    const userId =
      user?.id || user?._id;

    if (!userId) return false;

    return (
      event.registeredStudents || []
    ).some((student) => {

      const id =
        typeof student === 'string'
          ? student
          : student?._id ||
            student?.id;

      return (
        String(id) ===
        String(userId)
      );
    });
  };


  // =====================================================
  // USER ATTENDANCE
  // =====================================================

  const isUserAttended = (event) => {

    const userId =
      user?.id || user?._id;

    if (!userId) return false;

    return (
      event.participants || []
    ).some((participant) => {

      const id =
        typeof participant === 'string'
          ? participant
          : participant?._id ||
            participant?.id;

      return (
        String(id) ===
        String(userId)
      );
    });
  };


  // =====================================================
  // CAN THE CURRENT USER RUN CHECK-IN FOR THIS EVENT
  // Mirrors the backend's requireEventManager rule:
  // platform admins, or the admin of the owning club.
  // =====================================================

  const currentUserId =
    user?.id || user?._id;

  const clubAdminId = (club) =>
    club?.admin?._id || club?.admin;

  const isClubManager = (club) =>
    Boolean(currentUserId) &&
    Boolean(clubAdminId(club)) &&
    String(clubAdminId(club)) === String(currentUserId);

  // Clubs this account runs. Club leaders can only create and manage
  // events that belong to one of them.
  const managedClubs =
    clubs.filter(isClubManager);

  const canCreateEvents =
    user?.role === 'admin' ||
    managedClubs.length > 0;

  const selectableClubs =
    user?.role === 'admin'
      ? clubs
      : managedClubs;

  const canManageEvent = (event) => {

    if (!user) return false;

    if (user?.role === 'admin') {
      return true;
    }

    const clubId =
      event?.club?._id || event?.club;

    return isClubManager(
      clubs.find((club) => club._id === clubId)
    );
  };


  // =====================================================
  // REGISTER
  // =====================================================

  const handleConfirmRegister = async () => {

    if (!selectedEvent) return;

    const eventId =
      selectedEvent._id;

    if (
      registeringEvent ||
      actionLoadingIds.includes(eventId)
    ) {
      return;
    }

    setRegisteringEvent(true);

    setActionLoadingIds((ids) => [
      ...ids,
      eventId
    ]);

    try {

      await eventAPI.registerForEvent(
        eventId
      );

      setToast({
        message:
          'Successfully registered for event',
        type: 'success'
      });

      setShowRegisterModal(false);
      setSelectedEvent(null);

      await fetchEvents();

    } catch (error) {

      setToast({
        message:
          error.response?.data?.message ||
          'Registration failed',
        type: 'error'
      });

    } finally {

      setRegisteringEvent(false);

      setActionLoadingIds((ids) =>
        ids.filter(
          (id) => id !== eventId
        )
      );
    }
  };


  // =====================================================
  // UNREGISTER
  // =====================================================

  const handleUnregisterEvent =
    async (eventId) => {

      try {

        setActionLoadingIds((ids) => [
          ...ids,
          eventId
        ]);

        await eventAPI.unregisterFromEvent(
          eventId
        );

        setToast({
          message:
            'Successfully unregistered',
          type: 'success'
        });

        await fetchEvents();

      } catch (error) {

        setToast({
          message:
            error.response?.data?.message ||
            'Error unregistering',
          type: 'error'
        });

      } finally {

        setActionLoadingIds((ids) =>
          ids.filter(
            (id) => id !== eventId
          )
        );
      }
    };


  // =====================================================
  // CHECK-IN
  // =====================================================

  const handleOpenCheckinTicket =
    async (event) => {
      setCheckinTicketEvent(event);
    };


  // =====================================================
  // CREATE EVENT
  // =====================================================

  const handleCreateEvent =
    async (e) => {

      e.preventDefault();

      if (
        !formData.title ||
        !formData.description ||
        !formData.date ||
        !formData.endDate ||
        !formData.club
      ) {
        setToast({
          message:
            'Please fill all required fields',
          type: 'error'
        });

        return;
      }

      if (
        new Date(formData.endDate) <=
        new Date(formData.date)
      ) {
        setToast({
          message:
            'End date/time must be after start date/time',
          type: 'error'
        });

        return;
      }

      try {

        await eventAPI.createEvent(
          withInstantTimes(formData)
        );

        setToast({
          message:
            'Event created successfully',
          type: 'success'
        });

        setFormData({
          title: '',
          description: '',
          date: '',
          endDate: '',
          location: '',
          category: 'General',
          club: '',
          activityType: 'event',
          capacity: 120
        });

        setShowForm(false);

        await fetchEvents();

      } catch (error) {

        setToast({
          message:
            error.response?.data?.message ||
            'Error creating event',
          type: 'error'
        });
      }
    };


  // =====================================================
  // DELETE EVENT
  // =====================================================

  const handleDeleteEvent =
    async (eventId) => {

      try {

        await eventAPI.deleteEvent(
          eventId
        );

        setToast({
          message:
            'Event deleted successfully',
          type: 'success'
        });

        await fetchEvents();

      } catch (error) {

        setToast({
          message:
            error.response?.data?.message ||
            'Error deleting event',
          type: 'error'
        });
      }
    };


  const requestUnregisterEvent =
    (event) => {
      setPendingAction({
        title: `Unregister from ${event.title}?`,
        message:
          'You will lose your place and any check-in code issued for this event.',
        confirmLabel: 'Unregister',
        run: () => handleUnregisterEvent(event._id)
      });
    };


  const requestDeleteEvent =
    (event) => {
      setPendingAction({
        title: `Delete ${event.title}?`,
        message:
          'This removes the event, its registrations and the certificates already issued for it. This cannot be undone.',
        confirmLabel: 'Delete event',
        run: () => handleDeleteEvent(event._id)
      });
    };


  // =====================================================
  // FORMAT DATE
  // =====================================================

  const formatDate = (dateString) => {

    if (!dateString) {
      return 'TBD';
    }

    return new Date(
      dateString
    ).toLocaleString(
      'en-IN',
      {
        dateStyle: 'medium',
        timeStyle: 'short'
      }
    );
  };


  // =====================================================
  // FILTER EVENTS
  // =====================================================

  const filteredEvents =
    useMemo(() => {

      let result =
        [...events];

      // SEARCH
      if (search.trim()) {

        const query =
          search
            .toLowerCase()
            .trim();

        result =
          result.filter((event) => {

            const title =
              event.title
                ?.toLowerCase() || '';

            const description =
              event.description
                ?.toLowerCase() || '';

            const location =
              event.location
                ?.toLowerCase() || '';

            const category =
              event.category
                ?.toLowerCase() || '';

            const clubName =
              event.club?.clubName
                ?.toLowerCase() || '';

            return (
              title.includes(query) ||
              description.includes(query) ||
              location.includes(query) ||
              category.includes(query) ||
              clubName.includes(query)
            );
          });
      }

      // STATUS
      if (
        statusFilter !== 'all'
      ) {

        result =
          result.filter(
            (event) =>
              getEventStatus(event)
                .toLowerCase() ===
              statusFilter
          );
      }

      // CATEGORY
      if (
        categoryFilter !== 'all'
      ) {

        result =
          result.filter(
            (event) =>
              (
                event.category ||
                'General'
              ) === categoryFilter
          );
      }

      // CLUB
      if (
        clubFilter !== 'all'
      ) {

        result =
          result.filter(
            (event) =>
              event.club?._id ===
              clubFilter ||
              event.club ===
              clubFilter
          );
      }

      // SORT
      result.sort((a, b) => {

        if (sortBy === 'date') {

          return (
            new Date(a.date) -
            new Date(b.date)
          );
        }

        if (sortBy === 'newest') {

          return (
            new Date(b.createdAt || b.date) -
            new Date(a.createdAt || a.date)
          );
        }

        if (sortBy === 'title') {

          return a.title.localeCompare(
            b.title
          );
        }

        return 0;
      });

      return result;

    }, [
      events,
      search,
      statusFilter,
      categoryFilter,
      clubFilter,
      sortBy
    ]);


  const EVENTS_PER_PAGE = 9;

  const totalPages = Math.max(
    1,
    Math.ceil(
      filteredEvents.length / EVENTS_PER_PAGE
    )
  );

  const safePage =
    Math.min(currentPage, totalPages);

  const paginatedEvents =
    filteredEvents.slice(
      (safePage - 1) * EVENTS_PER_PAGE,
      safePage * EVENTS_PER_PAGE
    );

  useEffect(() => {
    setCurrentPage(1);
  }, [
    search,
    statusFilter,
    categoryFilter,
    clubFilter,
    sortBy
  ]);


  // =====================================================
  // CATEGORIES
  // =====================================================

  const categories =
    [
      ...new Set(
        events.map(
          (event) =>
            event.category ||
            'General'
        )
      )
    ];


  if (loading) {
    return (
      <LoadingScreen
        message="Loading events..."
      />
    );
  }


  const eventTabs = (
    <div
      className="mb-6 flex flex-wrap gap-2"
      role="tablist"
      aria-label="Event sources"
    >
      {[
        { value: 'campus', label: 'Campus events' },
        { value: 'external', label: 'External events' }
      ].map((tab) => (
        <button
          key={tab.value}
          type="button"
          role="tab"
          aria-selected={activeTab === tab.value}
          onClick={() => setActiveTab(tab.value)}
          className={`filter-pill ${
            activeTab === tab.value ? 'filter-pill-active' : ''
          }`}
        >
          {tab.label}
        </button>
      ))}
    </div>
  );


  // The external listings live in their own collection and their own
  // components, so switching here changes nothing about how the campus list
  // below loads, filters or registers.
  if (activeTab === 'external') {
    return (
      <div className="app-page">
        <Navbar />

        <main className="page-section pt-8">
          <div className="page-container">
            {eventTabs}

            <ExternalEvents />
          </div>
        </main>
      </div>
    );
  }


  // =====================================================
  // UI
  // =====================================================

  return (
    <div className="app-page">

      <Navbar />

      {toast && (
        <Toast
          message={toast.message}
          type={toast.type}
          onClose={() =>
            setToast(null)
          }
        />
      )}

      <main className="page-section pt-8">

        <div className="page-container">

          {eventTabs}

          {/* HEADER */}

          <div className="mb-8 flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">

            <div>

              <span className="eyebrow">
                Campus calendar
              </span>

              <h1 className="display-title text-4xl sm:text-5xl">
                All events
              </h1>

              <p className="section-copy mt-4">
                Discover campus events, register,
                attend and earn certificates.
              </p>

            </div>

            {canCreateEvents && (
              <button
                type="button"
                onClick={() =>
                  setShowForm(
                    (value) => !value
                  )
                }
                className="btn-primary"
              >
                <Plus size={18} />

                {showForm
                  ? 'Close'
                  : 'Create event'}
              </button>
            )}

          </div>


          {/* CREATE EVENT */}

          {showForm &&
            canCreateEvents && (

              <form
                onSubmit={
                  handleCreateEvent
                }
                className="app-card mb-8 space-y-5"
              >

                <h2 className="text-2xl font-black text-black">
                  Create new event
                </h2>


                <div className="grid gap-5 md:grid-cols-2">

                  <div>

                    <label className="field-label">
                      Event title *
                    </label>

                    <input
                      value={
                        formData.title
                      }
                      onChange={(e) =>
                        setFormData({
                          ...formData,
                          title:
                            e.target.value
                        })
                      }
                      className="field"
                      placeholder="Tech Workshop"
                      required
                    />

                  </div>


                  <div>

                    <label className="field-label">
                      Club *
                    </label>

                    <select
                      value={
                        formData.club
                      }
                      onChange={(e) =>
                        setFormData({
                          ...formData,
                          club:
                            e.target.value
                        })
                      }
                      className="field"
                      required
                    >

                      <option value="">
                        Select a club
                      </option>

                      {selectableClubs.map(
                        (club) => (

                          <option
                            key={
                              club._id
                            }
                            value={
                              club._id
                            }
                          >
                            {
                              club.clubName
                            }
                          </option>

                        )
                      )}

                    </select>

                  </div>

                </div>


                <div>

                  <label className="field-label">
                    Description *
                  </label>

                  <textarea
                    value={
                      formData.description
                    }
                    onChange={(e) =>
                      setFormData({
                        ...formData,
                        description:
                          e.target.value
                      })
                    }
                    className="field min-h-28"
                    placeholder="Describe the event"
                    required
                  />

                </div>


                {/* START + END */}

                <div className="grid gap-5 md:grid-cols-2">

                  <div>

                    <label className="field-label">
                      Start date & time *
                    </label>

                    <input
                      type="datetime-local"
                      value={ formData.date }
                      onChange={(e) =>
                        setFormData({
                          ...formData,
                          date:
                            e.target.value
                        })
                      }
                      className="field"
                      required
                    />

                  </div>


                  <div>

                    <label className="field-label">
                      End date & time *
                    </label>

                    <input
                      type="datetime-local"
                      value={
                        formData.endDate
                      }
                      min={
                        formData.date ||
                        undefined
                      }
                      onChange={(e) =>
                        setFormData({
                          ...formData,
                          endDate:
                            e.target.value
                        })
                      }
                      className="field"
                      required
                    />

                  </div>

                </div>


                <div className="grid gap-5 md:grid-cols-3">

                  <div>

                    <label className="field-label">
                      Location
                    </label>

                    <input
                      value={
                        formData.location
                      }
                      onChange={(e) =>
                        setFormData({
                          ...formData,
                          location:
                            e.target.value
                        })
                      }
                      className="field"
                      placeholder="Room 101"
                    />

                  </div>


                  <div>

                    <label className="field-label">
                      Category
                    </label>

                    <input
                      value={
                        formData.category
                      }
                      onChange={(e) =>
                        setFormData({
                          ...formData,
                          category:
                            e.target.value
                        })
                      }
                      className="field"
                      placeholder="Technical"
                    />

                  </div>


                  <div>

                    <label className="field-label">
                      Capacity
                    </label>

                    <input
                      type="number"
                      min="1"
                      value={
                        formData.capacity
                      }
                      onChange={(e) =>
                        setFormData({
                          ...formData,
                          capacity:
                            Number(
                              e.target.value
                            )
                        })
                      }
                      className="field"
                    />

                  </div>

                </div>


                <div>

                  <label className="field-label">
                    Activity type
                  </label>

                  <select
                    value={formData.activityType}
                    onChange={(e) =>
                      setFormData({
                        ...formData,
                        activityType: e.target.value
                      })
                    }
                    className="field"
                  >
                    {ACTIVITY_OPTIONS.map((option) => (
                      <option
                        key={option.value}
                        value={option.value}
                      >
                        {`${option.label} — ${option.xp} XP per verified attendee`}
                      </option>
                    ))}
                  </select>

                  <p className="mt-2 text-xs leading-5 text-slate-500">
                    Decides which XP a verified check-in pays.
                  </p>

                </div>


                <div className="flex flex-col gap-3 sm:flex-row">

                  <button
                    type="submit"
                    className="btn-primary"
                  >
                    Create event
                  </button>

                  <button
                    type="button"
                    onClick={() =>
                      setShowForm(false)
                    }
                    className="btn-secondary"
                  >
                    Cancel
                  </button>

                </div>

              </form>

            )}


          {/* SEARCH + FILTER */}

          <div className="app-card mb-8">

            <div className="flex items-center gap-2 mb-5">

              <Search
                size={20}
                className="text-[#145f82]"
              />

              <h2 className="text-xl font-black">
                Find events
              </h2>

            </div>


            <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-5">

              <div className="lg:col-span-2">

                <input
                  value={search}
                  onChange={(e) =>
                    setSearch(
                      e.target.value
                    )
                  }
                  className="field"
                  placeholder="Search events..."
                />

              </div>


              <select
                value={statusFilter}
                onChange={(e) =>
                  setStatusFilter(
                    e.target.value
                  )
                }
                className="field"
              >

                <option value="all">
                  All statuses
                </option>

                <option value="upcoming">
                  Upcoming
                </option>

                <option value="ongoing">
                  Ongoing
                </option>

                <option value="completed">
                  Completed
                </option>

                <option value="cancelled">
                  Cancelled
                </option>

              </select>


              <select
                value={categoryFilter}
                onChange={(e) =>
                  setCategoryFilter(
                    e.target.value
                  )
                }
                className="field"
              >

                <option value="all">
                  All categories
                </option>

                {categories.map(
                  (category) => (

                    <option
                      key={category}
                      value={category}
                    >
                      {category}
                    </option>

                  )
                )}

              </select>


              <select
                value={clubFilter}
                onChange={(e) =>
                  setClubFilter(
                    e.target.value
                  )
                }
                className="field"
              >

                <option value="all">
                  All clubs
                </option>

                {clubs.map(
                  (club) => (

                    <option
                      key={club._id}
                      value={club._id}
                    >
                      {
                        club.clubName
                      }
                    </option>

                  )
                )}

              </select>

            </div>


            <div className="mt-4 flex flex-col sm:flex-row gap-3">

              <select
                value={sortBy}
                onChange={(e) =>
                  setSortBy(
                    e.target.value
                  )
                }
                className="field sm:w-52"
              >

                <option value="date">
                  Sort by date
                </option>

                <option value="newest">
                  Newest
                </option>

                <option value="title">
                  Title
                </option>

              </select>


              <button
                type="button"
                onClick={() => {

                  setSearch('');
                  setStatusFilter('all');
                  setCategoryFilter('all');
                  setClubFilter('all');
                  setSortBy('date');

                }}
                className="btn-secondary"
              >
                Clear filters
              </button>

            </div>

          </div>


          {/* EVENT COUNT */}

          <div className="mb-5">

            <p className="text-sm font-bold text-slate-500">
              {filteredEvents.length}{' '}
              event
              {filteredEvents.length !== 1
                ? 's'
                : ''}{' '}
              found
            </p>

          </div>


          {/* RATE-REMINDER: attended, finished, not yet rated */}

          {pendingFeedback.length > 0 && (
            <div className="app-card mb-5 border-[#bcddeb] bg-[#e8f5fb]/60 dark:bg-transparent">
              <p className="text-sm font-black text-[#073c57] dark:text-slate-100">
                Rate the events you attended
              </p>
              <p className="mt-1 text-xs text-slate-600 dark:text-slate-300">
                Your 1-5 ratings are what feed the student satisfaction
                scores in club analytics.
              </p>
              <ul className="mt-3 flex flex-wrap gap-2">
                {pendingFeedback.slice(0, 5).map((event) => (
                  <li key={event._id}>
                    <button
                      type="button"
                      onClick={() => openRating(event)}
                      className="filter-pill hover:border-[#145f82]"
                      title={
                        event.club?.clubName
                          ? `${event.club.clubName} - ${new Date(event.date).toLocaleDateString()}`
                          : undefined
                      }
                    >
                      <Star size={12} className="mr-1 inline" />
                      {event.title}
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          )}


          {/* EVENTS */}

          {filteredEvents.length > 0 ? (

            <>

            <div className="grid gap-5 lg:grid-cols-2">

              {paginatedEvents.map(
                (event) => {

                  const status =
                    getEventStatus(
                      event
                    );

                  const registered =
                    isUserRegistered(
                      event
                    );

                  const attended =
                    isUserAttended(
                      event
                    );

                  const full =
                    (
                      event.registeredStudents
                        ?.length || 0
                    ) >=
                    event.capacity;

                  const loadingAction =
                    actionLoadingIds.includes(
                      event._id
                    );


                  return (

                    <article
                      key={event._id}
                      className="app-card app-card-hover"
                    >

                      {/* HEADER */}

                      <div className="mb-5 flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">

                        <div>

                          <h3 className="text-2xl font-black text-black">
                            {event.title}
                          </h3>

                          <p className="mt-2 text-sm leading-6 text-slate-600">
                            {
                              event.description
                            }
                          </p>

                        </div>


                        <span
                          className={`chip ${
                            status ===
                            'Completed'
                              ? 'bg-red-100 text-red-700 border border-red-200'
                              : status ===
                                'Ongoing'
                              ? 'bg-yellow-100 text-yellow-700 border border-yellow-200'
                              : status ===
                                'Cancelled'
                              ? 'bg-gray-100 text-gray-700 border border-gray-200'
                              : 'bg-green-100 text-green-700 border border-green-200'
                          }`}
                        >
                          {status}
                        </span>

                      </div>


                      {/* DETAILS */}

                      <div className="mb-5 grid gap-3 text-sm font-bold text-slate-600">

                        <div className="flex items-center gap-2">

                          <Calendar
                            size={17}
                            className="text-[#145f82]"
                          />

                          Start:{' '}
                          {formatDate(
                            event.date
                          )}

                        </div>


                        <div className="flex items-center gap-2">

                          <Clock
                            size={17}
                            className="text-[#145f82]"
                          />

                          End:{' '}
                          {formatDate(
                            event.endDate
                          )}

                        </div>


                        <div className="flex items-center gap-2">

                          <MapPin
                            size={17}
                            className="text-[#145f82]"
                          />

                          {
                            event.location ||
                            'To be announced'
                          }

                        </div>


                        <div className="flex items-center gap-2">

                          <Users
                            size={17}
                            className="text-[#145f82]"
                          />

                          {
                            event.registeredStudents
                              ?.length ||
                            0
                          }{' '}
                          /{' '}
                          {event.capacity}{' '}
                          registered

                        </div>

                      </div>


                      {/* CALENDAR */}

                      {(status === 'Upcoming' ||
                        status === 'Ongoing') && (

                        <div className="mb-5">
                          <AddToCalendar
                            event={event}
                            onNotify={setToast}
                          />
                        </div>

                      )}


                      {/* ACTIONS */}

                      <div className="flex flex-wrap gap-2 mt-auto">


                        {/* REGISTER */}

                        {!registered &&
                          status ===
                            'Upcoming' && (

                            <button
                              type="button"
                              onClick={() => {

                                setSelectedEvent(
                                  event
                                );

                                setShowRegisterModal(
                                  true
                                );

                              }}
                              disabled={
                                full ||
                                loadingAction
                              }
                              className="btn-primary flex-1"
                            >

                              {full
                                ? 'Full'
                                : 'Register'}

                            </button>

                          )}


                        {/* UNREGISTER */}

                        {registered &&
                          status ===
                            'Upcoming' && (

                            <button
                              type="button"
                              onClick={() =>
                                requestUnregisterEvent(
                                  event
                                )
                              }
                              disabled={
                                loadingAction
                              }
                              className="btn-danger flex-1"
                            >
                              Tap to unregister
                            </button>

                          )}


                        {/* CHECK-IN CODE */}

                        {registered &&
                          status ===
                            'Ongoing' &&
                          !attended && (

                            <button
                              type="button"
                              onClick={() =>
                                handleOpenCheckinTicket(
                                  event
                                )
                              }
                              disabled={
                                loadingAction
                              }
                              className="btn-primary flex-1 flex items-center justify-center gap-2"
                            >

                              <QrCode
                                size={18}
                              />

                              Check in

                            </button>

                          )}


                        {/* ATTENDED */}

                        {attended && (

                          <div className="flex flex-1 items-center gap-2">

                            <div className="flex flex-1 items-center justify-center gap-2 rounded-xl bg-green-100 text-green-700 font-bold px-4 py-3">

                              <CheckCircle
                                size={18}
                              />

                              Attended

                            </div>

                            {status ===
                              'Completed' && (

                              <button
                                type="button"
                                onClick={() =>
                                  openRating(
                                    event
                                  )
                                }
                                className="btn-secondary flex items-center gap-2"
                              >
                                <Star size={15} />
                                {myFeedbackByEvent[
                                  String(event._id)
                                ]
                                  ? 'Edit rating'
                                  : 'Rate'}
                              </button>

                            )}

                          </div>

                        )}


                        {/* REGISTERED BUT EVENT NOT ONGOING */}

                        {registered &&
                          !attended &&
                          status ===
                            'Upcoming' && (

                            <span className="text-xs font-bold text-slate-500 flex items-center gap-1">

                              <Clock
                                size={14}
                              />

                              Check-in code
                              appears when
                              event starts

                            </span>

                          )}


                        {/* EVENT DELETE - ORGANISER */}

                        {canManageEvent(
                          event
                        ) && (

                          <button
                            type="button"
                            onClick={() =>
                              requestDeleteEvent(
                                event
                              )
                            }
                            className="btn-secondary px-3"
                            aria-label={`Delete ${event.title}`}
                          >
                            <Trash2
                              size={18}
                            />
                          </button>

                        )}

                      </div>


                      {/* ORGANISER CHECK-IN DESK */}

                      {canManageEvent(
                        event
                      ) &&
                        status ===
                          'Ongoing' && (

                          <EventCheckInDesk
                            event={event}
                            onNotify={setToast}
                            onVerified={fetchEvents}
                          />

                        )}

                    </article>

                  );

                }
              )}

            </div>

            <Pagination
              page={safePage}
              totalPages={totalPages}
              onChange={(nextPage) => {
                setCurrentPage(nextPage);
                window.scrollTo({
                  top: 0,
                  behavior: 'smooth'
                });
              }}
            />

            </>

          ) : (

            <EmptyState
              icon={Calendar}
              title="No events match your filters"
              message="Try a different search term, category or club to see more campus events."
              actionLabel="Clear filters"
              onAction={() => {
                setSearch('');
                setStatusFilter('all');
                setCategoryFilter('all');
                setClubFilter('all');
              }}
            />

          )}

        </div>

      </main>


      {/* REGISTER MODAL */}

      <RegisterEventModal
        event={selectedEvent}
        isOpen={
          showRegisterModal
        }
        onClose={() => {

          setShowRegisterModal(
            false
          );

          setSelectedEvent(
            null
          );

        }}
        onConfirm={
          handleConfirmRegister
        }
        loading={
          registeringEvent
        }
      />

      <CheckInTicketModal
        event={checkinTicketEvent}
        onClose={() => setCheckinTicketEvent(null)}
      />

      {/* RATE-EVENT MODAL */}

      {rateTarget && (
        <div
          className="modal-backdrop"
          onClick={() => !submittingRating && setRateTarget(null)}
        >
          <div
            className="modal-card w-full max-w-md"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="eyebrow">Event feedback</p>
                <h3 className="text-lg font-black text-[#073c57] dark:text-slate-100">
                  {rateTarget.title}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setRateTarget(null)}
                className="text-slate-400 hover:text-slate-600"
                aria-label="Close"
              >
                <X size={18} />
              </button>
            </div>

            <div className="mt-4 flex items-center gap-1.5">
              {[1, 2, 3, 4, 5].map((star) => (
                <button
                  key={star}
                  type="button"
                  onClick={() => setRatingValue(star)}
                  aria-label={`${star} star${star > 1 ? 's' : ''}`}
                  className="p-1"
                >
                  <Star
                    size={30}
                    className={
                      star <= ratingValue
                        ? 'fill-[#c2703d] text-[#c2703d]'
                        : 'text-slate-300 dark:text-slate-600'
                    }
                  />
                </button>
              ))}
              <span className="ml-2 text-xs text-slate-500">
                {ratingValue ? `${ratingValue}/5` : 'Tap a star'}
              </span>
            </div>

            <label className="mt-4 flex flex-col gap-1">
              <span className="field-label">
                Comment (optional)
              </span>
              <textarea
                className="field min-h-[90px]"
                maxLength={500}
                value={ratingComment}
                onChange={(e) => setRatingComment(e.target.value)}
                placeholder="What did you enjoy, or what could be better?"
              />
            </label>

            <div className="mt-4 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setRateTarget(null)}
                className="btn-soft"
                disabled={submittingRating}
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={submitRating}
                className="btn-primary flex items-center gap-2"
                disabled={submittingRating}
              >
                {submittingRating ? 'Saving...' : 'Submit rating'}
              </button>
            </div>
          </div>
        </div>
      )}

      <ConfirmDialog
        isOpen={Boolean(pendingAction)}
        title={pendingAction?.title}
        message={pendingAction?.message}
        confirmLabel={pendingAction?.confirmLabel}
        onCancel={() => setPendingAction(null)}
        onConfirm={() => {
          const action = pendingAction;
          setPendingAction(null);
          action?.run();
        }}
      />

    </div>
  );
};

export default Events;