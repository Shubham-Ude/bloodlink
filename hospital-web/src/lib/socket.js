import { io } from 'socket.io-client';
import { API_BASE_URL } from './api';

export function createHospitalSocket(token) {
  return io(API_BASE_URL, {
    auth: { token },
    transports: ['websocket', 'polling'],
    reconnectionAttempts: 10,
  });
}
