import dotenv from 'dotenv';

dotenv.config();

const parseTiers = (raw) => {
  if (!raw) return [5, 15, 35];
  const parsed = raw
    .split(',')
    .map((v) => Number(v.trim()))
    .filter((n) => Number.isFinite(n) && n > 0);
  return parsed.length > 0 ? parsed.sort((a, b) => a - b) : [5, 15, 35];
};

export const config = {
  port: Number(process.env.PORT || 5000),
  mongodbUri: process.env.MONGODB_URI || 'mongodb://127.0.0.1:27017/bloodlink',
  jwtSecret: process.env.JWT_SECRET || 'bloodlink-dev-secret-change-in-production',
  jwtExpiresIn: process.env.JWT_EXPIRES_IN || '7d',
  escalationTierRadiiKm: parseTiers(process.env.ESCALATION_TIER_RADII_KM),
  escalationTierTimeoutMs: Number(process.env.ESCALATION_TIER_TIMEOUT_MS || 45000),
  routingApiUrl: (process.env.ROUTING_API_URL || '').trim(),
  routingTopN: Number(process.env.ROUTING_TOP_N || 5),
  locationPingWindowMs: Number(process.env.LOCATION_PING_WINDOW_MS ?? 2500),
  twilio: {
    accountSid: process.env.TWILIO_ACCOUNT_SID || '',
    authToken: process.env.TWILIO_AUTH_TOKEN || '',
    fromNumber: process.env.TWILIO_FROM_NUMBER || '',
  },
  smtp: {
    host: process.env.SMTP_HOST || '',
    port: Number(process.env.SMTP_PORT || 587),
    secure: process.env.SMTP_SECURE === 'true',
    user: process.env.SMTP_USER || '',
    pass: process.env.SMTP_PASS || '',
    from: process.env.SMTP_FROM || 'noreply@bloodlink.local',
  },
};
