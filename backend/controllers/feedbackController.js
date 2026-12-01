import mongoose from 'mongoose';
import Feedback from '../models/Feedback.js';
import Event from '../models/Event.js';
import Attendance from '../models/Attendance.js';
import { canManageEvent } from '../middleware/permissions.js';

const parseRating = (value) => {
  const rating = Number(value);

  if (!Number.isInteger(rating) || rating < 1 || rating > 5) {
    return null;
  }

  return rating;
};

// Feedback is only meaningful for events that actually happened and that the
// student attended. Cancelled events are excluded; completion is derived from
// endDate the same way every other read in this app does it.
const assertRateable = async (eventId, userId) => {
  if (!mongoose.isValidObjectId(eventId)) {
    return { error: 'Invalid event id', status: 400 };
  }

  const event = await Event.findById(eventId);

  if (!event) {
    return { error: 'Event not found', status: 404 };
  }

  if (event.status === 'cancelled') {
    return { error: 'Cancelled events cannot be rated', status: 400 };
  }

  if (event.endDate > new Date()) {
    return {
      error: 'You can rate an event only after it has ended',
      status: 400
    };
  }

  const attended =
    (await Attendance.exists({ event: event._id, user: userId })) ||
    event.participants.some((p) => p.toString() === userId);

  if (!attended) {
    return {
      error: 'Only students who attended this event can rate it',
      status: 403
    };
  }

  return { event };
};

// =====================================================
// SUBMIT (OR UPDATE) EVENT FEEDBACK
// =====================================================
export const submitFeedback = async (req, res) => {
  try {
    const { eventId, rating, comment } = req.body;

    const parsedRating = parseRating(rating);

    if (!parsedRating) {
      return res
        .status(400)
        .json({ message: 'Rating must be an integer between 1 and 5' });
    }

    if (comment != null && String(comment).trim().length > 500) {
      return res
        .status(400)
        .json({ message: 'Comment must be 500 characters or fewer' });
    }

    const { event, error, status } = await assertRateable(
      eventId,
      req.user.id
    );

    if (error) {
      return res.status(status).json({ message: error });
    }

    const feedback = await Feedback.findOneAndUpdate(
      { event: event._id, user: req.user.id },
      {
        event: event._id,
        club: event.club,
        user: req.user.id,
        rating: parsedRating,
        comment: String(comment || '').trim()
      },
      { upsert: true, new: true, setDefaultsOnInsert: true }
    );

    res.status(201).json({
      message: 'Thanks for your feedback',
      feedback
    });
  } catch (error) {
    console.error('Submit feedback error:', error);

    if (error.code === 11000) {
      return res.status(409).json({ message: 'Feedback already recorded' });
    }

    res.status(500).json({ message: 'Server error', error: error.message });
  }
};

// =====================================================
// MY FEEDBACK
// =====================================================
export const getMyFeedback = async (req, res) => {
  try {
    const feedback = await Feedback.find({ user: req.user.id })
      .populate('event', 'title date endDate')
      .populate('club', 'clubName')
      .sort({ createdAt: -1 });

    res.status(200).json({ feedback });
  } catch (error) {
    console.error('Get my feedback error:', error);
    res.status(500).json({ message: 'Server error', error: error.message });
  }
};

// =====================================================
// EVENTS I ATTENDED BUT HAVE NOT RATED YET
// =====================================================
export const getPendingFeedback = async (req, res) => {
  try {
    const rated = await Feedback.find({ user: req.user.id }).select('event');
    const ratedIds = new Set(rated.map((f) => String(f.event)));

    const attendances = await Attendance.find({ user: req.user.id })
      .sort({ checkedInAt: -1 })
      .limit(200)
      .select('event');

    const eventIds = [...new Set(attendances.map((a) => String(a.event)))]
      .filter((id) => !ratedIds.has(id));

    const events = await Event.find({
      _id: { $in: eventIds },
      endDate: { $lt: new Date() },
      status: { $ne: 'cancelled' }
    })
      .select('title date endDate club')
      .populate('club', 'clubName')
      .sort({ endDate: -1 });

    res.status(200).json({ events });
  } catch (error) {
    console.error('Get pending feedback error:', error);
    res.status(500).json({ message: 'Server error', error: error.message });
  }
};

// =====================================================
// FEEDBACK FOR ONE EVENT - ORGANISERS / ADMIN ONLY
// =====================================================
export const getEventFeedback = async (req, res) => {
  try {
    const { eventId } = req.params;

    if (!mongoose.isValidObjectId(eventId)) {
      return res.status(400).json({ message: 'Invalid event id' });
    }

    if (!(await canManageEvent(req.user, eventId))) {
      return res
        .status(403)
        .json({ message: 'Not authorized to view this feedback' });
    }

    const feedback = await Feedback.find({ event: eventId })
      .populate('user', 'name email')
      .sort({ createdAt: -1 });

    res.status(200).json({ feedback });
  } catch (error) {
    console.error('Get event feedback error:', error);
    res.status(500).json({ message: 'Server error', error: error.message });
  }
};

// =====================================================
// DELETE MY FEEDBACK
// =====================================================
export const deleteMyFeedback = async (req, res) => {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) {
      return res.status(400).json({ message: 'Invalid feedback id' });
    }

    const deleted = await Feedback.findOneAndDelete({
      _id: req.params.id,
      user: req.user.id
    });

    if (!deleted) {
      return res.status(404).json({ message: 'Feedback not found' });
    }

    res.status(200).json({ message: 'Feedback removed' });
  } catch (error) {
    console.error('Delete feedback error:', error);
    res.status(500).json({ message: 'Server error', error: error.message });
  }
};
