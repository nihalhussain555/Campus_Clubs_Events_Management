import mongoose from 'mongoose';

// Append-only log of club membership changes. Club.members stays the source of
// truth for current membership; this collection exists only so growth charts
// have real join/leave dates instead of guesses.
const membershipLogSchema = new mongoose.Schema({
  club: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Club',
    required: true
  },

  user: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: true
  },

  action: {
    type: String,
    enum: ['joined', 'left'],
    required: true
  },

  at: {
    type: Date,
    default: Date.now
  }
});

membershipLogSchema.index({ club: 1, at: 1 });

export default mongoose.model('MembershipLog', membershipLogSchema);
