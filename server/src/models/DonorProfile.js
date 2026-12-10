import mongoose from 'mongoose';

export const BLOOD_GROUPS = ['A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-'];

const donationRecordSchema = new mongoose.Schema(
  {
    requestId: { type: mongoose.Schema.Types.ObjectId, ref: 'BloodRequest', default: null },
    hospitalName: { type: String, required: true },
    bloodGroup: { type: String, enum: BLOOD_GROUPS, required: true },
    units: { type: Number, default: 1 },
    donatedAt: { type: Date, required: true },
    status: {
      type: String,
      enum: ['scheduled', 'completed', 'deferred', 'withdrawn'],
      default: 'completed',
    },
  },
  { _id: true }
);

const donorProfileSchema = new mongoose.Schema(
  {
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      unique: true,
    },
    bloodGroup: {
      type: String,
      enum: BLOOD_GROUPS,
      required: true,
    },
    gender: {
      type: String,
      enum: ['male', 'female', 'other'],
      default: 'male',
    },
    age: {
      type: Number,
      required: true,
      min: 1,
      max: 120,
    },
    weight: {
      type: Number,
      required: true,
      min: 1,
    },
    hemoglobin: {
      type: Number,
      required: true,
      min: 1,
    },
    lastDonationDate: {
      type: Date,
      default: null,
    },
    conditions: {
      recentInfection: { type: Boolean, default: false },
      chronicIllness: { type: Boolean, default: false },
      recentSurgeryOrTattoo: { type: Boolean, default: false },
      onMedication: { type: Boolean, default: false },
      pregnantOrNursing: { type: Boolean, default: false },
      otherDisqualifying: { type: String, default: '' },
    },
    availability: {
      type: Boolean,
      default: true,
    },
    locationPermission: {
      type: Boolean,
      default: true,
    },
    areaLabel: {
      type: String,
      default: 'Akurdi, Pune',
    },
    location: {
      type: {
        type: String,
        enum: ['Point'],
        default: 'Point',
      },
      coordinates: {
        // GeoJSON format: [longitude, latitude]
        type: [Number],
        default: [73.7606, 18.6448],
      },
    },
    locationUpdatedAt: {
      type: Date,
      default: Date.now,
    },
    locationAccuracyMeters: {
      type: Number,
      default: null,
    },
    locationSource: {
      type: String,
      enum: ['live_ping', 'gps_foreground', 'background_significant_move', 'manual'],
      default: 'manual',
    },
    totalNotified: { type: Number, default: 0 },
    totalAccepted: { type: Number, default: 0 },
    totalDeclined: { type: Number, default: 0 },
    verificationStatus: {
      type: String,
      enum: ['pending', 'verified', 'rejected'],
      default: 'pending',
      index: true,
    },
    medicalReport: {
      labName: { type: String, default: '' },
      referenceId: { type: String, default: '' },
      reportDate: { type: Date, default: null },
      notes: { type: String, default: '' },
      attachmentName: { type: String, default: '' },
      attachmentDataUrl: { type: String, default: '' },
      submittedAt: { type: Date, default: null },
    },
    verifiedByHospitalId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Hospital',
      default: null,
    },
    verifiedByHospitalName: {
      type: String,
      default: '',
    },
    verifiedAt: {
      type: Date,
      default: null,
    },
    verificationNotes: {
      type: String,
      default: '',
    },
    snoozedUntil: {
      type: Date,
      default: null,
    },
    donationHistory: {
      type: [donationRecordSchema],
      default: [],
    },
  },
  { timestamps: true }
);

donorProfileSchema.index({ location: '2dsphere' });

export const DonorProfile = mongoose.model('DonorProfile', donorProfileSchema);
