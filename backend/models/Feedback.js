import mongoose from 'mongoose';

// Student ratings for events they actually attended. This is the only source
// for the "student satisfaction" pillar of club performance; nothing here is
// inferred or backfilled from other signals.
const feedbackSchema = new mongoose.Schema(
  {
    event: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Event',
      required: true
    },

    // Denormalised from Event.club so per-club aggregates avoid a $lookup.
    club: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Club',
      required: true,
      index: true
    },

    user: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true
    },

    rating: {
      type: Number,
      required: true,
      min: 1,
      max: 5
    },

    comment: {
      type: String,
      trim: true,
      maxlength: 500,
      default: ''
    }
  },
  { timestamps: true }
);

// One rating per student per event.
feedbackSchema.index({ event: 1, user: 1 }, { unique: true });
feedbackSchema.index({ club: 1, createdAt: -1 });

export default mongoose.model('Feedback', feedbackSchema);
