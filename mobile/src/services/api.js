import AsyncStorage from '@react-native-async-storage/async-storage';
import Constants from 'expo-constants';
import { Platform } from 'react-native';
import { io } from 'socket.io-client';

const TOKEN_KEY = 'bloodlink_donor_token';
const URL_KEY = 'bloodlink_api_url';

function detectLanApiUrl() {
  if (Platform.OS === 'web') {
    if (typeof window !== 'undefined' && window.location?.hostname) {
      return `http://${window.location.hostname}:5000`;
    }
    return 'http://localhost:5000';
  }

  const hostUri =
    Constants.expoConfig?.hostUri ||
    Constants.manifest2?.extra?.expoGo?.debuggerHost ||
    Constants.manifest?.debuggerHost ||
    '';

  const host = String(hostUri).split(':')[0].trim();
  if (
    host &&
    host !== 'localhost' &&
    host !== '127.0.0.1' &&
    !host.endsWith('.exp.direct')
  ) {
    return `http://${host}:5000`;
  }

  return Platform.OS === 'android' ? 'http://10.0.2.2:5000' : 'http://localhost:5000';
}

function normalizeApiUrl(raw) {
  const clean = String(raw || '').trim().replace(/\/+$/, '');
  if (!clean) return '';
  if (clean.startsWith('http://') || clean.startsWith('https://')) return clean;
  return `https://${clean}`;
}

export const DEFAULT_API_URL =
  normalizeApiUrl(process.env.EXPO_PUBLIC_API_BASE_URL) || detectLanApiUrl();

let cachedApiUrl = DEFAULT_API_URL;
let cachedToken = null;

function withTimeout(promise, ms, fallback = null) {
  return Promise.race([
    promise,
    new Promise((resolve) => setTimeout(() => resolve(fallback), ms)),
  ]);
}

export async function loadSessionConfig() {
  const [savedUrl, savedToken] = await withTimeout(
    Promise.all([
      AsyncStorage.getItem(URL_KEY),
      AsyncStorage.getItem(TOKEN_KEY),
    ]),
    2000,
    [null, null]
  );

  const detected = detectLanApiUrl();
  if (savedUrl) {
    const isStaleEmulatorOrLocal =
      savedUrl === 'http://10.0.2.2:5000' ||
      savedUrl.startsWith('http://localhost:') ||
      savedUrl.startsWith('http://127.0.0.1:');

    if (
      Platform.OS !== 'web' &&
      isStaleEmulatorOrLocal &&
      detected !== 'http://10.0.2.2:5000' &&
      !process.env.EXPO_PUBLIC_API_BASE_URL
    ) {
      cachedApiUrl = detected;
      AsyncStorage.setItem(URL_KEY, detected).catch(() => {});
    } else {
      cachedApiUrl = savedUrl;
    }
  } else {
    cachedApiUrl = detected;
  }
  if (savedToken) cachedToken = savedToken;
  return { apiUrl: cachedApiUrl, token: cachedToken };
}

export async function setApiBaseUrl(url) {
  const clean = (url || '').trim().replace(/\/+$/, '') || DEFAULT_API_URL;
  cachedApiUrl = clean;
  await AsyncStorage.setItem(URL_KEY, clean);
  return clean;
}

export function getApiBaseUrl() {
  return cachedApiUrl;
}

export async function setAuthToken(token) {
  cachedToken = token || null;
  if (token) {
    await AsyncStorage.setItem(TOKEN_KEY, token);
  } else {
    await AsyncStorage.removeItem(TOKEN_KEY);
  }
}

export async function apiRequest(
  path,
  { method = 'GET', body, token, timeoutMs = 10000 } = {}
) {
  const authToken = token ?? cachedToken;
  const controller =
    typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timer =
    controller && timeoutMs > 0
      ? setTimeout(() => controller.abort(), timeoutMs)
      : null;

  let res;
  try {
    res = await fetch(`${cachedApiUrl}${path}`, {
      method,
      headers: {
        'Content-Type': 'application/json',
        ...(authToken ? { Authorization: `Bearer ${authToken}` } : {}),
      },
      ...(body ? { body: JSON.stringify(body) } : {}),
      ...(controller ? { signal: controller.signal } : {}),
    });
  } catch (err) {
    if (err?.name === 'AbortError') {
      throw new Error(`Request timed out connecting to ${cachedApiUrl}`);
    }
    throw err;
  } finally {
    if (timer) clearTimeout(timer);
  }

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.error || `Request failed (${res.status})`);
  }
  return data;
}

export function createDonorSocket(token) {
  return io(cachedApiUrl, {
    auth: { token: token ?? cachedToken },
    transports: ['websocket', 'polling'],
    reconnectionAttempts: 10,
  });
}
