import mongoose from 'mongoose';
import { BLOOD_GROUPS } from './DonorProfile.js';

const tierHistorySchema = new mongoose.Schema(
  {
    tier: { type: Number, required: true },
    radiusKm: { type: Number, required: true },
    notifiedCount: { type: Number, default: 0 },
    triggeredAt: { type: Date, default: Date.now },
  },
  { _id: false }
);

const bloodRequestSchema = new mongoose.Schema(
  {
    hospitalId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Hospital',
      required: true,
    },
    bloodGroup: {
      type: String,
      enum: BLOOD_GROUPS,
      required: true,
    },
    units: {
      type: Number,
      required: true,
      min: 1,
      max: 20,
    },
    urgency: {
      type: String,
      enum: ['critical', 'high', 'medium'],
      default: 'high',
    },
    notes: {
      type: String,
      default: '',
    },
    location: {
      type: {
        type: String,
        enum: ['Point'],
        default: 'Point',
      },
      coordinates: {
        // [longitude, latitude]
        type: [Number],
        required: true,
      },
    },
    status: {
      type: String,
      enum: ['open', 'matching', 'partially_fulfilled', 'fulfilled', 'cancelled', 'exhausted'],
      default: 'matching',
    },
    acceptedUnits: {
      type: Number,
      default: 0,
    },
    currentTier: {
      type: Number,
      default: 1,
    },
    currentRadiusKm: {
      type: Number,
      default: 5,
    },
    escalationStatus: {
      type: String,
      enum: ['active', 'stopped_fulfilled', 'stopped_exhausted', 'stopped_cancelled'],
      default: 'active',
    },
    nextEscalationAt: {
      type: Date,
      default: null,
    },
    tierHistory: {
      type: [tierHistorySchema],
      default: [],
    },
    screeningSummary: {
      totalDonorsEvaluated: { type: Number, default: 0 },
      compatibleCount: { type: Number, default: 0 },
      eligibleCompatibleCount: { type: Number, default: 0 },
      ineligibleCompatibleCount: { type: Number, default: 0 },
    },
    urgencyProfile: {
      timeoutMs: { type: Number, default: 45000 },
      batchSize: { type: Number, default: 3 },
      fatigueCap24h: { type: Number, default: 3 },
    },
    relayedHospitals: {
      type: [
        new mongoose.Schema(
          {
            hospitalId: { type: mongoose.Schema.Types.ObjectId, ref: 'Hospital', required: true },
            hospitalName: { type: String, required: true },
            address: { type: String, default: '' },
            distanceKm: { type: Number, default: 0 },
            relayedAt: { type: Date, default: Date.now },
          },
          { _id: false }
        ),
      ],
      default: [],
    },
    auditLog: {
      type: [
        new mongoose.Schema(
          {
            action: { type: String, required: true },
            actorRole: { type: String, default: 'system' },
            actorName: { type: String, default: 'BloodLink Engine' },
            details: { type: String, default: '' },
            timestamp: { type: Date, default: Date.now },
          },
          { _id: true }
        ),
      ],
      default: [],
    },
  },
  { timestamps: true }
);

bloodRequestSchema.index({ location: '2dsphere' });

export const BloodRequest = mongoose.model('BloodRequest', bloodRequestSchema);
