import * as Location from 'expo-location';
import React, { useEffect, useState } from 'react';
import {
  Alert,
  Platform,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { apiRequest } from '../services/api';
import {
  getBackgroundTrackingStatus,
  startSignificantMovementTracking,
  stopSignificantMovementTracking,
} from '../services/backgroundLocation';

const BLOOD_GROUPS = ['O-', 'O+', 'A-', 'A+', 'B-', 'B+', 'AB-', 'AB+'];

const CONDITION_FIELDS = [
  { key: 'recentInfection', label: 'Recent infection / fever' },
  { key: 'chronicIllness', label: 'Chronic illness' },
  { key: 'recentSurgeryOrTattoo', label: 'Recent surgery or tattoo (<6 mo)' },
  { key: 'onMedication', label: 'Disqualifying medication' },
  { key: 'pregnantOrNursing', label: 'Currently pregnant or nursing' },
];

export default function ProfileScreen({ profile, eligibility, onUpdated }) {
  const [bloodGroup, setBloodGroup] = useState(profile?.bloodGroup || 'O+');
  const [gender, setGender] = useState(profile?.gender || 'male');
  const [age, setAge] = useState(String(profile?.age || 24));
  const [weight, setWeight] = useState(String(profile?.weight || 65));
  const [hemoglobin, setHemoglobin] = useState(String(profile?.hemoglobin || 14.0));
  const [lastDonationDate, setLastDonationDate] = useState(
    profile?.lastDonationDate ? String(profile.lastDonationDate).slice(0, 10) : ''
  );
  const [availability, setAvailability] = useState(Boolean(profile?.availability));
  const [locationPermission, setLocationPermission] = useState(
    Boolean(profile?.locationPermission)
  );
  const [areaLabel, setAreaLabel] = useState(profile?.areaLabel || 'Akurdi, Pune');
  const [lat, setLat] = useState(String(profile?.location?.coordinates?.[1] ?? 18.6495));
  const [lng, setLng] = useState(String(profile?.location?.coordinates?.[0] ?? 73.7652));
  const [conditions, setConditions] = useState(profile?.conditions || {});
  const [labName, setLabName] = useState(profile?.medicalReport?.labName || '');
  const [reportRefId, setReportRefId] = useState(profile?.medicalReport?.referenceId || '');
  const [reportNotes, setReportNotes] = useState(profile?.medicalReport?.notes || '');
  const [attachmentName, setAttachmentName] = useState(
    profile?.medicalReport?.attachmentName || ''
  );
  const [attachmentDataUrl, setAttachmentDataUrl] = useState(
    profile?.medicalReport?.attachmentDataUrl || ''
  );
  const [saving, setSaving] = useState(false);
  const [bgStatus, setBgStatus] = useState({ active: false, reason: '' });

  useEffect(() => {
    getBackgroundTrackingStatus().then(setBgStatus);
  }, []);

  useEffect(() => {
    if (!profile) return;
    setBloodGroup(profile.bloodGroup);
    setGender(profile.gender);
    setAge(String(profile.age));
    setWeight(String(profile.weight));
    setHemoglobin(String(profile.hemoglobin));
    setLastDonationDate(
      profile.lastDonationDate ? String(profile.lastDonationDate).slice(0, 10) : ''
    );
    setAvailability(Boolean(profile.availability));
    setLocationPermission(Boolean(profile.locationPermission));
    setAreaLabel(profile.areaLabel || 'Akurdi, Pune');
    if (profile.location?.coordinates) {
      setLng(String(profile.location.coordinates[0]));
      setLat(String(profile.location.coordinates[1]));
    }
    setConditions(profile.conditions || {});
    setLabName(profile.medicalReport?.labName || '');
    setReportRefId(profile.medicalReport?.referenceId || '');
    setReportNotes(profile.medicalReport?.notes || '');
    setAttachmentName(profile.medicalReport?.attachmentName || '');
    setAttachmentDataUrl(profile.medicalReport?.attachmentDataUrl || '');
  }, [profile]);

  const showAlert = (title, message) => {
    if (Platform.OS === 'web') {
      window.alert(`${title}: ${message}`);
    } else {
      Alert.alert(title, message);
    }
  };

  const handleToggleAvailability = async (val) => {
    setAvailability(val);
    try {
      const data = await apiRequest('/api/donors/availability', {
        method: 'PATCH',
        body: { availability: val },
      });
      onUpdated(data);
    } catch (err) {
      setAvailability(!val);
      showAlert('Error', err.message);
    }
  };

  const handleCaptureGps = async () => {
    try {
      const { status } = await Location.requestForegroundPermissionsAsync();
      if (status !== 'granted') {
        setLocationPermission(false);
        showAlert(
          'Location Permission Denied',
          'Enable location permission in device settings or enter coordinates manually.'
        );
        return;
      }

      const pos = await Location.getCurrentPositionAsync({
        accuracy: Location.Accuracy.Balanced,
      });
      const newLat = Number(pos.coords.latitude.toFixed(5));
      const newLng = Number(pos.coords.longitude.toFixed(5));
      setLat(String(newLat));
      setLng(String(newLng));
      setLocationPermission(true);

      const data = await apiRequest('/api/donors/availability', {
        method: 'PATCH',
        body: {
          locationPermission: true,
          coordinates: [newLng, newLat],
        },
      });
      onUpdated(data);
      showAlert('GPS Updated', `Coordinates updated to ${newLat}, ${newLng}`);
    } catch (err) {
      showAlert('GPS Error', err.message);
    }
  };

  const handleWebFilePick = (event) => {
    const file = event.target?.files?.[0];
    if (!file) return;
    if (file.size > 2 * 1024 * 1024) {
      showAlert('File Too Large', 'Please choose a report file under 2 MB.');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      setAttachmentName(file.name);
      setAttachmentDataUrl(String(reader.result || ''));
    };
    reader.readAsDataURL(file);
  };

  const handleSaveProfile = async () => {
    setSaving(true);
    try {
      const data = await apiRequest('/api/donors/me', {
        method: 'PUT',
        body: {
          bloodGroup,
          gender,
          age: Number(age),
          weight: Number(weight),
          hemoglobin: Number(hemoglobin),
          lastDonationDate: lastDonationDate.trim() || null,
          availability,
          locationPermission,
          areaLabel,
          coordinates: [Number(lng), Number(lat)],
          conditions,
          medicalReport: {
            labName,
            referenceId: reportRefId,
            notes: reportNotes,
            attachmentName,
            attachmentDataUrl,
          },
        },
      });
      onUpdated(data);
      showAlert(
        'Saved',
        data.reverificationTriggered
          ? 'Eligibility & report submitted. Status is now Pending Hospital Verification.'
          : 'Eligibility settings updated.'
      );
    } catch (err) {
      showAlert('Save Failed', err.message);
    } finally {
      setSaving(false);
    }
  };

  const handleToggleSnooze = async () => {
    const isSnoozed =
      profile?.snoozedUntil && new Date(profile.snoozedUntil).getTime() > Date.now();
    try {
      const data = await apiRequest('/api/donors/availability', {
        method: 'PATCH',
        body: { snoozedHours: isSnoozed ? 0 : 24 },
      });
      onUpdated(data);
      showAlert(
        isSnoozed ? 'Alerts Resumed' : 'Alerts Snoozed (24h)',
        isSnoozed
          ? 'Emergency blood alert notifications are active again.'
          : 'You will not receive new blood alerts for the next 24 hours.'
      );
    } catch (err) {
      showAlert('Error', err.message);
    }
  };

  const isSnoozed =
    profile?.snoozedUntil && new Date(profile.snoozedUntil).getTime() > Date.now();

  const vStatus = profile?.verificationStatus || 'pending';

  return (
    <ScrollView contentContainerStyle={styles.container}>
      {/* Hospital Report Verification Card */}
      <View
        style={[
          styles.verifyCard,
          vStatus === 'verified'
            ? styles.verifyPass
            : vStatus === 'rejected'
            ? styles.verifyReject
            : styles.verifyPending,
        ]}
      >
        <Text style={styles.verifyTitle}>
          Hospital Verification: {vStatus.toUpperCase()}
        </Text>
        <Text style={styles.verifySub}>
          {vStatus === 'verified'
            ? `Verified by ${profile?.verifiedByHospitalName || 'Hospital'}.`
            : vStatus === 'rejected'
            ? `Rejected by ${profile?.verifiedByHospitalName || 'Hospital'}${
                profile?.verificationNotes ? `: ${profile.verificationNotes}` : ''
              }. Update your report below and save to resubmit.`
            : 'Your medical report is awaiting hospital verification before you can be matched to emergency requests.'}
        </Text>
      </View>

      {/* Eligibility Status Card */}
      <View
        style={[
          styles.eligCard,
          eligibility?.eligible ? styles.eligPass : styles.eligFail,
        ]}
      >
        <Text style={styles.eligTitle}>
          Preliminary Eligibility:{' '}
          {eligibility?.eligible ? 'ELIGIBLE' : 'NOT CURRENTLY ELIGIBLE'}
        </Text>
        {!eligibility?.eligible &&
          eligibility?.reasons?.map((r, idx) => (
            <Text key={idx} style={styles.eligReason}>
              • {r}
            </Text>
          ))}
        <Text style={styles.disclaimer}>
          {eligibility?.disclaimer ||
            'Preliminary software screening only, not medical clearance. Final donation clearance must be determined by qualified medical professionals.'}
        </Text>
      </View>

      {/* Availability & Location Controls */}
      <View style={styles.card}>
        <Text style={styles.sectionTitle}>Availability & Location</Text>

        <View style={styles.switchRow}>
          <View style={{ flex: 1 }}>
            <Text style={styles.switchLabel}>Available to Donate</Text>
            <Text style={styles.switchHint}>Receive emergency hospital alerts</Text>
          </View>
          <Switch value={availability} onValueChange={handleToggleAvailability} />
        </View>

        <View style={styles.switchRow}>
          <View style={{ flex: 1 }}>
            <Text style={styles.switchLabel}>Location Permission</Text>
            <Text style={styles.switchHint}>Required for proximity & radius tiers</Text>
          </View>
          <Switch value={locationPermission} onValueChange={setLocationPermission} />
        </View>

        <TouchableOpacity style={styles.gpsBtn} onPress={handleCaptureGps}>
          <Text style={styles.gpsBtnText}>Capture Current Device GPS</Text>
        </TouchableOpacity>

        <TouchableOpacity
          style={[styles.gpsBtn, bgStatus.active ? styles.snoozeActiveBtn : styles.snoozeBtn]}
          onPress={async () => {
            if (bgStatus.active) {
              await stopSignificantMovementTracking();
              setBgStatus(await getBackgroundTrackingStatus());
            } else {
              const res = await startSignificantMovementTracking({ requestPermission: true });
              setBgStatus(res);
              showAlert(
                res.active ? 'Background Tracking Active' : 'Background Tracking Info',
                res.reason
              );
            }
          }}
        >
          <Text style={bgStatus.active ? styles.snoozeActiveText : styles.snoozeText}>
            {bgStatus.active
              ? 'Background >1 km Tracking: ACTIVE (Tap to Pause)'
              : 'Enable Background Tracking (>1 km Move)'}
          </Text>
        </TouchableOpacity>
        {Boolean(bgStatus.reason) && (
          <Text style={styles.switchHint}>{bgStatus.reason}</Text>
        )}

        <TouchableOpacity
          style={[styles.gpsBtn, isSnoozed ? styles.snoozeActiveBtn : styles.snoozeBtn]}
          onPress={handleToggleSnooze}
        >
          <Text style={isSnoozed ? styles.snoozeActiveText : styles.snoozeText}>
            {isSnoozed ? 'Resume Alerts (Currently Snoozed 24h)' : 'Snooze Alerts for 24h'}
          </Text>
        </TouchableOpacity>

        <Text style={styles.label}>Area Label</Text>
        <TextInput style={styles.input} value={areaLabel} onChangeText={setAreaLabel} />

        <View style={styles.row2}>
          <View style={{ flex: 1 }}>
            <Text style={styles.label}>Latitude</Text>
            <TextInput
              style={styles.input}
              value={lat}
              onChangeText={setLat}
              keyboardType="numeric"
            />
          </View>
          <View style={{ flex: 1 }}>
            <Text style={styles.label}>Longitude</Text>
            <TextInput
              style={styles.input}
              value={lng}
              onChangeText={setLng}
              keyboardType="numeric"
            />
          </View>
        </View>
      </View>

      {/* Health & Screening Parameters */}
      <View style={styles.card}>
        <Text style={styles.sectionTitle}>Donor Health & Screening Profile</Text>

        <Text style={styles.label}>Blood Group</Text>
        <View style={styles.chipWrap}>
          {BLOOD_GROUPS.map((bg) => (
            <TouchableOpacity
              key={bg}
              style={[styles.chip, bloodGroup === bg && styles.chipActive]}
              onPress={() => setBloodGroup(bg)}
            >
              <Text style={[styles.chipText, bloodGroup === bg && styles.chipTextActive]}>
                {bg}
              </Text>
            </TouchableOpacity>
          ))}
        </View>

        <Text style={styles.label}>Gender (90d male / 120d female gap)</Text>
        <View style={styles.chipWrap}>
          {['male', 'female', 'other'].map((g) => (
            <TouchableOpacity
              key={g}
              style={[styles.chip, gender === g && styles.chipActive]}
              onPress={() => setGender(g)}
            >
              <Text style={[styles.chipText, gender === g && styles.chipTextActive]}>
                {g}
              </Text>
            </TouchableOpacity>
          ))}
        </View>

        <View style={styles.row3}>
          <View style={{ flex: 1 }}>
            <Text style={styles.label}>Age (18–65)</Text>
            <TextInput
              style={styles.input}
              value={age}
              onChangeText={setAge}
              keyboardType="numeric"
            />
          </View>
          <View style={{ flex: 1 }}>
            <Text style={styles.label}>Weight (≥45 kg)</Text>
            <TextInput
              style={styles.input}
              value={weight}
              onChangeText={setWeight}
              keyboardType="numeric"
            />
          </View>
          <View style={{ flex: 1 }}>
            <Text style={styles.label}>Hb (≥12.5)</Text>
            <TextInput
              style={styles.input}
              value={hemoglobin}
              onChangeText={setHemoglobin}
              keyboardType="decimal-pad"
            />
          </View>
        </View>

        <Text style={styles.label}>Last Donation Date (YYYY-MM-DD, optional)</Text>
        <TextInput
          style={styles.input}
          value={lastDonationDate}
          onChangeText={setLastDonationDate}
          placeholder="YYYY-MM-DD or leave blank"
        />

        <Text style={[styles.sectionTitle, { marginTop: 14 }]}>
          Disqualifying Medical Conditions
        </Text>
        {CONDITION_FIELDS.map((c) => (
          <View key={c.key} style={styles.switchRow}>
            <Text style={styles.switchLabel}>{c.label}</Text>
            <Switch
              value={Boolean(conditions[c.key])}
              onValueChange={(v) => setConditions((prev) => ({ ...prev, [c.key]: v }))}
            />
          </View>
        ))}

        <Text style={[styles.sectionTitle, { marginTop: 16 }]}>
          Medical Report Submission (Hospital Verification)
        </Text>
        <Text style={styles.switchHint}>
          Editing health metrics or report details sets status to Pending until a hospital verifies your report.
        </Text>

        <Text style={styles.label}>Diagnostic Lab / Hospital Name</Text>
        <TextInput
          style={styles.input}
          value={labName}
          onChangeText={setLabName}
          placeholder="e.g., Ruby Hall Diagnostics, Akurdi"
        />

        <Text style={styles.label}>Report Reference ID</Text>
        <TextInput
          style={styles.input}
          value={reportRefId}
          onChangeText={setReportRefId}
          placeholder="e.g., RHD-2026-88412"
        />

        <Text style={styles.label}>Report Summary / Notes</Text>
        <TextInput
          style={styles.input}
          value={reportNotes}
          onChangeText={setReportNotes}
          placeholder="CBC & blood group confirmation notes"
        />

        {Platform.OS === 'web' && (
          <View style={{ marginTop: 10 }}>
            <Text style={styles.label}>Attach Lab Report Image / PDF (optional)</Text>
            <input type="file" accept="image/*,.pdf" onChange={handleWebFilePick} />
            {Boolean(attachmentName) && (
              <Text style={styles.switchHint}>Attached: {attachmentName}</Text>
            )}
          </View>
        )}

        <TouchableOpacity
          style={[styles.saveBtn, saving && { opacity: 0.65 }]}
          disabled={saving}
          onPress={handleSaveProfile}
        >
          <Text style={styles.saveBtnText}>
            {saving ? 'Saving & Submitting...' : 'Save Eligibility & Report'}
          </Text>
        </TouchableOpacity>
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: {
    padding: 16,
    paddingBottom: 32,
  },
  verifyCard: {
    borderRadius: 14,
    padding: 14,
    borderWidth: 1,
    marginBottom: 12,
  },
  verifyPass: {
    backgroundColor: '#ecfdf5',
    borderColor: '#6ee7b7',
  },
  verifyPending: {
    backgroundColor: '#eff6ff',
    borderColor: '#93c5fd',
  },
  verifyReject: {
    backgroundColor: '#fef2f2',
    borderColor: '#fca5a5',
  },
  verifyTitle: {
    fontSize: 13,
    fontWeight: '800',
    color: '#0f172a',
  },
  verifySub: {
    fontSize: 12,
    color: '#334155',
    marginTop: 4,
    lineHeight: 17,
  },
  eligCard: {
    borderRadius: 14,
    padding: 14,
    borderWidth: 1,
    marginBottom: 14,
  },
  eligPass: {
    backgroundColor: '#ecfdf5',
    borderColor: '#a7f3d0',
  },
  eligFail: {
    backgroundColor: '#fffbeb',
    borderColor: '#fde68a',
  },
  eligTitle: {
    fontSize: 14,
    fontWeight: '800',
    color: '#0f172a',
    marginBottom: 4,
  },
  eligReason: {
    fontSize: 12,
    color: '#92400e',
    marginTop: 2,
  },
  disclaimer: {
    fontSize: 11,
    color: '#475569',
    marginTop: 8,
    lineHeight: 16,
  },
  card: {
    backgroundColor: '#ffffff',
    borderRadius: 14,
    padding: 14,
    borderWidth: 1,
    borderColor: '#e2e8f0',
    marginBottom: 14,
  },
  sectionTitle: {
    fontSize: 15,
    fontWeight: '800',
    color: '#0f172a',
    marginBottom: 8,
  },
  switchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 8,
    borderBottomWidth: 1,
    borderBottomColor: '#f1f5f9',
  },
  switchLabel: {
    fontSize: 13,
    fontWeight: '600',
    color: '#1e293b',
  },
  switchHint: {
    fontSize: 11,
    color: '#64748b',
  },
  gpsBtn: {
    backgroundColor: '#eff6ff',
    borderWidth: 1,
    borderColor: '#bfdbfe',
    borderRadius: 10,
    paddingVertical: 10,
    alignItems: 'center',
    marginTop: 10,
    marginBottom: 6,
  },
  gpsBtnText: {
    color: '#1d4ed8',
    fontWeight: '700',
    fontSize: 13,
  },
  snoozeBtn: {
    backgroundColor: '#f8fafc',
    borderColor: '#cbd5e1',
    marginTop: 4,
  },
  snoozeActiveBtn: {
    backgroundColor: '#fffbeb',
    borderColor: '#fcd34d',
    marginTop: 4,
  },
  snoozeText: {
    color: '#334155',
    fontWeight: '700',
    fontSize: 13,
  },
  snoozeActiveText: {
    color: '#b45309',
    fontWeight: '700',
    fontSize: 13,
  },
  label: {
    fontSize: 12,
    fontWeight: '600',
    color: '#475569',
    marginTop: 8,
    marginBottom: 4,
  },
  input: {
    borderWidth: 1,
    borderColor: '#cbd5e1',
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 8,
    fontSize: 13,
    backgroundColor: '#ffffff',
  },
  row2: {
    flexDirection: 'row',
    gap: 10,
  },
  row3: {
    flexDirection: 'row',
    gap: 8,
  },
  chipWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
  },
  chip: {
    borderWidth: 1,
    borderColor: '#cbd5e1',
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 6,
    backgroundColor: '#f8fafc',
  },
  chipActive: {
    backgroundColor: '#e11d48',
    borderColor: '#e11d48',
  },
  chipText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#334155',
  },
  chipTextActive: {
    color: '#ffffff',
  },
  saveBtn: {
    backgroundColor: '#e11d48',
    borderRadius: 10,
    paddingVertical: 13,
    alignItems: 'center',
    marginTop: 16,
  },
  saveBtnText: {
    color: '#ffffff',
    fontWeight: '700',
    fontSize: 14,
  },
});
