import mongoose from 'mongoose';

import { LOCATION_CATEGORY_IDS } from '../utils/campusLocations.js';

// One document per physical place on campus. Events reference these instead of
// copying the coordinates, so moving a hall means editing one record rather
// than every event that was ever held in it.
//
// There is deliberately no seed data here: the coordinates have to come from a
// real survey or from an admin clicking the map, and a plausible-looking default
// would be indistinguishable from a genuine entry once it shipped.
const campusLocationSchema = new mongoose.Schema(
  {
    name: {
      type: String,
      required: [true, 'Please provide a location name'],
      trim: true,
      minlength: [2, 'Location name is too short'],
      maxlength: [120, 'Location name must be 120 characters or fewer']
    },

    // A short label such as "BLK-A" shown beside the marker. Optional because
    // several places (the ground, the parking lot) have no code.
    code: {
      type: String,
      default: '',
      trim: true,
      maxlength: [40, 'Building code must be 40 characters or fewer']
    },

    description: {
      type: String,
      default: '',
      trim: true,
      maxlength: [1000, 'Description must be 1000 characters or fewer']
    },

    category: {
      type: String,
      required: [true, 'Please choose a location category'],
      enum: {
        values: LOCATION_CATEGORY_IDS,
        message: 'Unknown location category'
      }
    },

    // Flat degrees rather than a GeoJSON point: nothing queries by radius, the
    // map filters in the browser, and two plain numbers keep the admin form and
    // the API payload obvious.
    latitude: {
      type: Number,
      required: [true, 'Latitude is required'],
      min: [-90, 'Latitude must be between -90 and 90'],
      max: [90, 'Latitude must be between -90 and 90']
    },

    longitude: {
      type: Number,
      required: [true, 'Longitude is required'],
      min: [-180, 'Longitude must be between -180 and 180'],
      max: [180, 'Longitude must be between -180 and 180']
    },

    image: {
      type: String,
      default: ''
    },

    // Places a club is normally based in. The relation is advisory - a club is
    // not deleted with the location and the location does not gain rights from
    // the club - so it is stored as plain references and populated on read.
    clubs: [
      {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'Club'
      }
    ],

    facilities: {
      type: [String],
      default: []
    },

    // Hidden rows stay addressable by id so an existing event keeps its venue,
    // but they leave the map and every student-facing listing.
    visible: {
      type: Boolean,
      default: true
    },

    createdBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null
    },

    updatedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null
    }
  },
  {
    timestamps: true
  }
);

// The map feed reads every visible location and the admin list sorts by name
// within a category filter, so both access patterns start here.
campusLocationSchema.index({ visible: 1, category: 1 });

// Names are unique because they are what an event's free-text venue is matched
// against: two "Library" rows would make that match ambiguous, and the map would
// silently pin an event to the wrong building. The controller checks
// case-insensitively first and reports a readable conflict; this index is what
// stops two simultaneous writes that both passed that check.
campusLocationSchema.index({ name: 1 }, { unique: true });

campusLocationSchema.virtual('coordinates').get(function getCoordinates() {
  return [this.latitude, this.longitude];
});

export default mongoose.model('CampusLocation', campusLocationSchema);
