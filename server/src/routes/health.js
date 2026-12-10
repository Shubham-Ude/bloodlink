import { Router } from 'express';
import mongoose from 'mongoose';
import { config } from '../config/env.js';

const router = Router();

router.get('/', (req, res) => {
  const dbReady = mongoose.connection.readyState === 1;
  res.json({
    status: dbReady ? 'ok' : 'degraded',
    service: 'bloodlink-server',
    database: dbReady ? 'connected' : 'disconnected',
    integrations: {
      routingApiConfigured: Boolean(config.routingApiUrl),
      twilioConfigured: Boolean(config.twilio.accountSid && config.twilio.authToken),
      smtpConfigured: Boolean(config.smtp.host && config.smtp.user),
    },
    escalationTierRadiiKm: config.escalationTierRadiiKm,
    timestamp: new Date().toISOString(),
  });
});

export default router;
