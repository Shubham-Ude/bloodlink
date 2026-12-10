import mongoose from 'mongoose';
import { BLOOD_GROUPS } from './DonorProfile.js';

const donorMatchSchema = new mongoose.Schema(
  {
    requestId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'BloodRequest',
      required: true,
      index: true,
    },
    donorId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'DonorProfile',
      required: true,
    },
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
    donorBloodGroup: {
      type: String,
      enum: BLOOD_GROUPS,
      required: true,
    },
    isCompatible: {
      type: Boolean,
      required: true,
    },
    compatibilityType: {
      type: String,
      enum: ['exact', 'compatible', 'incompatible'],
      required: true,
    },
    eligible: {
      type: Boolean,
      required: true,
    },
    eligibilityReasons: {
      type: [String],
      default: [],
    },
    score: {
      type: Number,
      default: 0,
    },
    scoreBreakdown: {
      compatibilityScore: { type: Number, default: 0 },
      proximityScore: { type: Number, default: 0 },
      recencyScore: { type: Number, default: 0 },
      reliabilityScore: { type: Number, default: 0 },
    },
    distanceKm: {
      type: Number,
      required: true,
    },
    etaMinutes: {
      type: Number,
      default: null,
    },
    etaSource: {
      type: String,
      enum: ['routing_api', 'haversine_fallback'],
      default: 'haversine_fallback',
    },
    locationFreshness: {
      type: String,
      enum: ['live', 'recent', 'stale'],
      default: 'recent',
    },
    locationUpdatedAt: {
      type: Date,
      default: null,
    },
    tier: {
      type: Number,
      default: null,
    },
    notified: {
      type: Boolean,
      default: false,
    },
    notifiedAt: {
      type: Date,
      default: null,
    },
    notificationChannels: {
      type: [String],
      default: [],
    },
    responseStatus: {
      type: String,
      enum: ['pending', 'notified', 'accepted', 'declined', 'withdrawn', 'expired', 'ineligible'],
      default: 'pending',
    },
    respondedAt: {
      type: Date,
      default: null,
    },
    arrivalPin: {
      type: String,
      default: '',
    },
    fulfillmentStage: {
      type: String,
      enum: ['none', 'accepted', 'en_route', 'arrived', 'donated', 'deferred', 'withdrawn'],
      default: 'none',
    },
    enRouteUpdatedAt: { type: Date, default: null },
    arrivedAt: { type: Date, default: null },
    completedAt: { type: Date, default: null },
    deferralReason: { type: String, default: '' },
    previousLastDonationDate: { type: Date, default: null },
    messages: {
      type: [
        new mongoose.Schema(
          {
            senderRole: { type: String, enum: ['donor', 'hospital'], required: true },
            senderName: { type: String, required: true },
            text: { type: String, required: true, trim: true },
            sentAt: { type: Date, default: Date.now },
          },
          { _id: true }
        ),
      ],
      default: [],
    },
  },
  { timestamps: true }
);

donorMatchSchema.index({ requestId: 1, donorId: 1 }, { unique: true });

export const DonorMatch = mongoose.model('DonorMatch', donorMatchSchema);
