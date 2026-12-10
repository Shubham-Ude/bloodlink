import React, { useEffect, useState } from 'react';
import {
  Alert,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { apiRequest } from '../services/api';

export default function DonorAccountScreen({
  user,
  profile,
  eligibility,
  onUpdated,
  onLogout,
}) {
  const [editing, setEditing] = useState(false);
  const [name, setName] = useState(user?.name || '');
  const [phone, setPhone] = useState(user?.phone || '');
  const [areaLabel, setAreaLabel] = useState(profile?.areaLabel || 'Akurdi, Pune');
  const [saving, setSaving] = useState(false);

  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [changingPw, setChangingPw] = useState(false);

  useEffect(() => {
    setName(user?.name || '');
    setPhone(user?.phone || '');
    setAreaLabel(profile?.areaLabel || 'Akurdi, Pune');
  }, [user, profile]);

  const showAlert = (title, message) => {
    if (Platform.OS === 'web') {
      window.alert(`${title}: ${message}`);
    } else {
      Alert.alert(title, message);
    }
  };

  const handleSaveAccount = async () => {
    setSaving(true);
    try {
      const data = await apiRequest('/api/donors/me', {
        method: 'PUT',
        body: { name, phone, areaLabel },
      });
      onUpdated(data);
      setEditing(false);
      showAlert('Saved', 'Personal profile details updated.');
    } catch (err) {
      showAlert('Error', err.message);
    } finally {
      setSaving(false);
    }
  };

  const handleChangePassword = async () => {
    setChangingPw(true);
    try {
      const res = await apiRequest('/api/auth/change-password', {
        method: 'POST',
        body: { currentPassword, newPassword },
      });
      setCurrentPassword('');
      setNewPassword('');
      showAlert('Password Updated', res.message);
    } catch (err) {
      showAlert('Error', err.message);
    } finally {
      setChangingPw(false);
    }
  };

  const initials = (user?.name || 'D')
    .split(' ')
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0].toUpperCase())
    .join('');

  const vStatus = profile?.verificationStatus || 'pending';

  return (
    <ScrollView contentContainerStyle={styles.container}>
      {/* Identity Card */}
      <View style={styles.identityCard}>
        <View style={styles.identityTop}>
          <View style={styles.avatar}>
            <Text style={styles.avatarText}>{initials}</Text>
          </View>
          <View style={{ flex: 1 }}>
            <Text style={styles.identityName}>{user?.name || 'Donor'}</Text>
            <Text style={styles.identitySub}>{user?.email}</Text>
            <Text style={styles.identitySub}>{user?.phone}</Text>
          </View>
          <View style={styles.bloodBadge}>
            <Text style={styles.bloodBadgeText}>{profile?.bloodGroup || '—'}</Text>
          </View>
        </View>

        <View style={styles.statsRow}>
          <View style={styles.statItem}>
            <Text style={styles.statValue}>{profile?.totalNotified ?? 0}</Text>
            <Text style={styles.statLabel}>Alerts</Text>
          </View>
          <View style={styles.statItem}>
            <Text style={styles.statValue}>{profile?.totalAccepted ?? 0}</Text>
            <Text style={styles.statLabel}>Accepted</Text>
          </View>
          <View style={styles.statItem}>
            <Text style={styles.statValue}>{profile?.totalDeclined ?? 0}</Text>
            <Text style={styles.statLabel}>Declined</Text>
          </View>
          <View style={styles.statItem}>
            <Text style={styles.statValue}>{profile?.donationHistory?.length ?? 0}</Text>
            <Text style={styles.statLabel}>Donations</Text>
          </View>
        </View>

        <TouchableOpacity
          style={[styles.editToggleBtn, editing && styles.editToggleBtnActive]}
          onPress={() => setEditing((v) => !v)}
        >
          <Text style={[styles.editToggleText, editing && styles.editToggleTextActive]}>
            {editing ? 'Cancel Editing' : 'Edit Personal Details'}
          </Text>
        </TouchableOpacity>
      </View>

      {/* Verified Digital Donor Pass */}
      {vStatus === 'verified' && (
        <View style={styles.passCard}>
          <View style={styles.passHeader}>
            <Text style={styles.passBadge}>VERIFIED BLOODLINK DONOR PASS</Text>
            <Text style={styles.passId}>
              BLD-{String(profile?._id || '').slice(-6).toUpperCase()}
            </Text>
          </View>
          <Text style={styles.passName}>
            {user?.name} • {profile?.bloodGroup}
          </Text>
          <Text style={styles.passMeta}>
            Verified by: {profile?.verifiedByHospitalName || 'BloodLink Hospital'}
          </Text>
          {Boolean(profile?.verifiedAt) && (
            <Text style={styles.passMeta}>
              Verified Date: {String(profile.verifiedAt).slice(0, 10)}
            </Text>
          )}
        </View>
      )}

      {/* Account Overview or Edit Form */}
      {!editing ? (
        <View style={styles.card}>
          <Text style={styles.sectionTitle}>Account & Status Overview</Text>
          <View style={styles.kvRow}>
            <Text style={styles.kvKey}>Full Name</Text>
            <Text style={styles.kvVal}>{user?.name}</Text>
          </View>
          <View style={styles.kvRow}>
            <Text style={styles.kvKey}>Email</Text>
            <Text style={styles.kvVal}>{user?.email}</Text>
          </View>
          <View style={styles.kvRow}>
            <Text style={styles.kvKey}>Phone</Text>
            <Text style={styles.kvVal}>{user?.phone}</Text>
          </View>
          <View style={styles.kvRow}>
            <Text style={styles.kvKey}>Area</Text>
            <Text style={styles.kvVal}>{profile?.areaLabel || '—'}</Text>
          </View>
          <View style={styles.kvRow}>
            <Text style={styles.kvKey}>Hospital Verification</Text>
            <Text style={styles.kvVal}>{vStatus.toUpperCase()}</Text>
          </View>
          <View style={[styles.kvRow, { borderBottomWidth: 0 }]}>
            <Text style={styles.kvKey}>Eligibility Status</Text>
            <Text
              style={[
                styles.kvVal,
                { color: eligibility?.eligible ? '#059669' : '#b45309' },
              ]}
            >
              {eligibility?.eligible ? 'ELIGIBLE' : 'NOT ELIGIBLE'}
            </Text>
          </View>
        </View>
      ) : (
        <View style={styles.card}>
          <Text style={styles.sectionTitle}>Edit Personal Details</Text>
          <Text style={styles.label}>Full Name</Text>
          <TextInput style={styles.input} value={name} onChangeText={setName} />

          <Text style={styles.label}>Phone Number</Text>
          <TextInput
            style={styles.input}
            value={phone}
            onChangeText={setPhone}
            keyboardType="phone-pad"
          />

          <Text style={styles.label}>Area Label</Text>
          <TextInput style={styles.input} value={areaLabel} onChangeText={setAreaLabel} />

          <TouchableOpacity
            style={[styles.saveBtn, saving && { opacity: 0.65 }]}
            disabled={saving}
            onPress={handleSaveAccount}
          >
            <Text style={styles.saveBtnText}>
              {saving ? 'Saving...' : 'Save Personal Details'}
            </Text>
          </TouchableOpacity>
        </View>
      )}

      {/* Change Password Card */}
      <View style={styles.card}>
        <Text style={styles.sectionTitle}>Change Password</Text>
        <Text style={styles.label}>Current Password</Text>
        <TextInput
          style={styles.input}
          value={currentPassword}
          onChangeText={setCurrentPassword}
          secureTextEntry
          placeholder="••••••••"
        />
        <Text style={styles.label}>New Password (min 6 characters)</Text>
        <TextInput
          style={styles.input}
          value={newPassword}
          onChangeText={setNewPassword}
          secureTextEntry
          placeholder="••••••••"
        />
        <TouchableOpacity
          style={[styles.pwBtn, changingPw && { opacity: 0.65 }]}
          disabled={changingPw}
          onPress={handleChangePassword}
        >
          <Text style={styles.saveBtnText}>
            {changingPw ? 'Updating Password...' : 'Update Password'}
          </Text>
        </TouchableOpacity>
      </View>

      <TouchableOpacity style={styles.signOutCardBtn} onPress={onLogout}>
        <Text style={styles.signOutCardText}>Sign Out of Donor Account</Text>
      </TouchableOpacity>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: {
    padding: 16,
    paddingBottom: 32,
  },
  identityCard: {
    backgroundColor: '#ffffff',
    borderRadius: 16,
    padding: 16,
    borderWidth: 1,
    borderColor: '#e2e8f0',
    marginBottom: 14,
  },
  identityTop: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  avatar: {
    width: 50,
    height: 50,
    borderRadius: 25,
    backgroundColor: '#be123c',
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarText: {
    color: '#ffffff',
    fontSize: 18,
    fontWeight: '800',
  },
  identityName: {
    fontSize: 16,
    fontWeight: '800',
    color: '#0f172a',
  },
  identitySub: {
    fontSize: 12,
    color: '#64748b',
    marginTop: 1,
  },
  bloodBadge: {
    backgroundColor: '#fff1f2',
    borderWidth: 1,
    borderColor: '#fecdd3',
    borderRadius: 10,
    paddingHorizontal: 10,
    paddingVertical: 6,
  },
  bloodBadgeText: {
    fontSize: 16,
    fontWeight: '900',
    color: '#be123c',
  },
  statsRow: {
    flexDirection: 'row',
    marginTop: 14,
    paddingTop: 12,
    borderTopWidth: 1,
    borderTopColor: '#f1f5f9',
  },
  statItem: {
    flex: 1,
    alignItems: 'center',
  },
  statValue: {
    fontSize: 16,
    fontWeight: '800',
    color: '#0f172a',
  },
  statLabel: {
    fontSize: 11,
    color: '#64748b',
    marginTop: 2,
  },
  editToggleBtn: {
    marginTop: 14,
    borderWidth: 1,
    borderColor: '#cbd5e1',
    borderRadius: 10,
    paddingVertical: 9,
    alignItems: 'center',
    backgroundColor: '#f8fafc',
  },
  editToggleBtnActive: {
    backgroundColor: '#fff1f2',
    borderColor: '#fda4af',
  },
  editToggleText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#334155',
  },
  editToggleTextActive: {
    color: '#be123c',
  },
  passCard: {
    backgroundColor: '#064e3b',
    borderRadius: 16,
    padding: 16,
    marginBottom: 14,
  },
  passHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 8,
  },
  passBadge: {
    color: '#a7f3d0',
    fontSize: 10,
    fontWeight: '800',
    letterSpacing: 1,
  },
  passId: {
    color: '#ecfdf5',
    fontSize: 11,
    fontWeight: '700',
  },
  passName: {
    color: '#ffffff',
    fontSize: 17,
    fontWeight: '800',
    marginBottom: 4,
  },
  passMeta: {
    color: '#d1fae5',
    fontSize: 12,
    marginTop: 2,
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
  kvRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: 9,
    borderBottomWidth: 1,
    borderBottomColor: '#f1f5f9',
  },
  kvKey: {
    fontSize: 12,
    color: '#64748b',
    fontWeight: '600',
  },
  kvVal: {
    fontSize: 13,
    color: '#0f172a',
    fontWeight: '700',
    textAlign: 'right',
    flexShrink: 1,
    marginLeft: 12,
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
  saveBtn: {
    backgroundColor: '#e11d48',
    borderRadius: 10,
    paddingVertical: 12,
    alignItems: 'center',
    marginTop: 14,
  },
  pwBtn: {
    backgroundColor: '#0f172a',
    borderRadius: 10,
    paddingVertical: 12,
    alignItems: 'center',
    marginTop: 14,
  },
  saveBtnText: {
    color: '#ffffff',
    fontWeight: '700',
    fontSize: 14,
  },
  signOutCardBtn: {
    borderWidth: 1,
    borderColor: '#fecdd3',
    backgroundColor: '#fff1f2',
    borderRadius: 12,
    paddingVertical: 13,
    alignItems: 'center',
  },
  signOutCardText: {
    color: '#be123c',
    fontWeight: '700',
    fontSize: 14,
  },
});
