import mongoose from 'mongoose';
import { createAppServer } from './app.js';
import { config } from './config/env.js';
import { User } from './models/User.js';
import { seedDatabase } from './seed.js';

async function start() {
  try {
    await mongoose.connect(config.mongodbUri);
    console.log(`[BloodLink] Connected to MongoDB at ${config.mongodbUri}`);

    if (process.env.AUTO_SEED_IF_EMPTY === 'true') {
      const existingUsers = await User.countDocuments();
      if (existingUsers === 0) {
        console.log('[BloodLink] Empty database detected — seeding initial sample records...');
        await seedDatabase({ closeConnection: false });
      }
    }

    const { httpServer } = createAppServer();
    httpServer.listen(config.port, '0.0.0.0', () => {
      console.log(`[BloodLink] Server listening on http://localhost:${config.port}`);
    });
  } catch (err) {
    console.error('[BloodLink] Failed to start server:', err);
    process.exit(1);
  }
}

start();
