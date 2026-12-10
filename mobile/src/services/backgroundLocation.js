import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Location from 'expo-location';
import * as TaskManager from 'expo-task-manager';
import { Platform } from 'react-native';
import { DEFAULT_API_URL } from './api';

export const BACKGROUND_LOCATION_TASK = 'BLOODLINK_SIGNIFICANT_LOCATION';
const TOKEN_KEY = 'bloodlink_donor_token';
const URL_KEY = 'bloodlink_api_url';

// Register background task at module scope so Android OS wakes execute cleanly
if (Platform.OS !== 'web') {
  try {
    TaskManager.defineTask(BACKGROUND_LOCATION_TASK, async ({ data, error }) => {
      if (error || !data?.locations?.length) return;
      try {
        const [token, savedUrl] = await Promise.all([
          AsyncStorage.getItem(TOKEN_KEY),
          AsyncStorage.getItem(URL_KEY),
        ]);
        if (!token) return;

        const latest = data.locations[data.locations.length - 1];
        const coords = latest?.coords;
        if (!coords) return;

        const apiUrl = (savedUrl || DEFAULT_API_URL).replace(/\/+$/, '');
        await fetch(`${apiUrl}/api/donors/availability`, {
          method: 'PATCH',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({
            coordinates: [
              Number(coords.longitude.toFixed(5)),
              Number(coords.latitude.toFixed(5)),
            ],
            accuracyMeters: Number(coords.accuracy || 0),
            source: 'background_significant_move',
          }),
        });
      } catch {
        // Silent ignore in background task to avoid OS crash loops
      }
    });
  } catch {
    // Ignore when native TaskManager isn't available in runtime
  }
}

/**
 * Starts low-power significant-movement (>1 km) background location updates.
 * Gracefully returns { active: false, reason } on Web or Expo Go where
 * standalone native background permissions are unavailable.
 */
export async function startSignificantMovementTracking({ requestPermission = false } = {}) {
  if (Platform.OS === 'web') {
    return { active: false, reason: 'Background location requires Android/iOS native build.' };
  }

  try {
    const fg = requestPermission
      ? await Location.requestForegroundPermissionsAsync()
      : await Location.getForegroundPermissionsAsync();
    if (fg.status !== 'granted') {
      return { active: false, reason: 'Foreground location permission not granted.' };
    }

    const bg = requestPermission
      ? await Location.requestBackgroundPermissionsAsync()
      : await Location.getBackgroundPermissionsAsync();
    if (bg.status !== 'granted') {
      return {
        active: false,
        reason: 'Background location permission ("Allow all the time") not granted.',
      };
    }

    const alreadyStarted = await Location.hasStartedLocationUpdatesAsync(
      BACKGROUND_LOCATION_TASK
    );
    if (!alreadyStarted) {
      await Location.startLocationUpdatesAsync(BACKGROUND_LOCATION_TASK, {
        accuracy: Location.Accuracy.Balanced,
        distanceInterval: 1000, // 1 km significant movement threshold
        deferredUpdatesInterval: 15 * 60 * 1000, // 15 minutes
        deferredUpdatesDistance: 1000,
        pausesUpdatesAutomatically: true,
        foregroundService: {
          notificationTitle: 'BloodLink Donor Active',
          notificationBody:
            'Monitoring >1 km movement so nearby hospitals see accurate emergency distance.',
        },
      });
    }

    return { active: true, reason: 'Active (>1 km significant movement).' };
  } catch (err) {
    return {
      active: false,
      reason:
        err?.message ||
        'Background updates require a standalone Android APK / Development Build.',
    };
  }
}

export async function stopSignificantMovementTracking() {
  if (Platform.OS === 'web') return;
  try {
    const started = await Location.hasStartedLocationUpdatesAsync(BACKGROUND_LOCATION_TASK);
    if (started) {
      await Location.stopLocationUpdatesAsync(BACKGROUND_LOCATION_TASK);
    }
  } catch {
    // Ignore if unavailable
  }
}

export async function getBackgroundTrackingStatus() {
  if (Platform.OS === 'web') {
    return { active: false, reason: 'Not supported in browser preview (Android APK only).' };
  }
  try {
    const started = await Location.hasStartedLocationUpdatesAsync(BACKGROUND_LOCATION_TASK);
    return {
      active: started,
      reason: started
        ? 'Active (>1 km significant movement)'
        : 'Inactive — tap below to enable "Allow all the time" location.',
    };
  } catch {
    return {
      active: false,
      reason: 'Requires standalone Android APK / Development Build.',
    };
  }
}
