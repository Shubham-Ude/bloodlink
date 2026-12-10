import http from 'node:http';
import cors from 'cors';
import express from 'express';
import jwt from 'jsonwebtoken';
import { Server as SocketIOServer } from 'socket.io';
import { config } from './config/env.js';
import { Hospital } from './models/Hospital.js';
import { User } from './models/User.js';
import authRoutes from './routes/auth.js';
import donorRoutes from './routes/donors.js';
import healthRoutes from './routes/health.js';
import hospitalRoutes from './routes/hospitals.js';
import requestRoutes from './routes/requests.js';
import { handleLocationPong } from './services/locationPingService.js';
import { setSocketIo } from './services/notificationService.js';

export function createAppServer() {
  const app = express();
  const httpServer = http.createServer(app);

  app.use(cors({ origin: '*', credentials: false }));
  app.use(express.json({ limit: '5mb' }));

  app.get('/', (req, res) => {
    res.json({
      service: 'bloodlink-server',
      status: 'ok',
      health: '/api/health',
    });
  });

  app.use('/api/health', healthRoutes);
  app.use('/api/auth', authRoutes);
  app.use('/api/donors', donorRoutes);
  app.use('/api/hospitals', hospitalRoutes);
  app.use('/api/requests', requestRoutes);

  app.use((err, req, res, next) => {
    console.error('[Express Error]', err);
    res.status(err.status || 500).json({ error: err.message || 'Internal server error' });
  });

  const io = new SocketIOServer(httpServer, {
    cors: {
      origin: '*',
      methods: ['GET', 'POST', 'PUT', 'PATCH'],
    },
  });

  io.use(async (socket, next) => {
    try {
      const token =
        socket.handshake.auth?.token ||
        (socket.handshake.headers?.authorization || '').replace(/^Bearer\s+/i, '');

      if (!token) {
        return next(new Error('Authentication token required'));
      }

      const payload = jwt.verify(token, config.jwtSecret);
      const user = await User.findById(payload.sub).select('-passwordHash').lean();
      if (!user) {
        return next(new Error('Invalid user'));
      }

      socket.user = user;
      return next();
    } catch {
      return next(new Error('Invalid authentication token'));
    }
  });

  io.on('connection', async (socket) => {
    const user = socket.user;
    if (user.role === 'donor') {
      socket.join(`user:${String(user._id)}`);
      socket.on('location:pong', (payload = {}) => {
        handleLocationPong({
          userId: user._id,
          requestId: payload.requestId,
          coordinates: payload.coordinates,
          accuracyMeters: payload.accuracyMeters,
        }).catch((err) => {
          console.warn('[Socket] location:pong error:', err.message);
        });
      });
    } else if (user.role === 'hospital') {
      socket.join('hospitals');
      const hospital = await Hospital.findOne({ userId: user._id }).lean();
      if (hospital) {
        socket.join(`hospital:${String(hospital._id)}`);
      }
    }

    socket.emit('socket:connected', {
      userId: String(user._id),
      role: user.role,
    });
  });

  setSocketIo(io);

  return { app, httpServer, io };
}
