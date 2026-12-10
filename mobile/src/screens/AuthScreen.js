import React, { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { apiRequest, getApiBaseUrl, setApiBaseUrl, setAuthToken } from '../services/api';

const BLOOD_GROUPS = ['O-', 'O+', 'A-', 'A+', 'B-', 'B+', 'AB-', 'AB+'];

export default function AuthScreen({ onAuthenticated }) {
  const [mode, setMode] = useState('login'); // 'login' | 'register' | 'forgot'
  const [resetStep, setResetStep] = useState('request'); // 'request' | 'confirm'
  const [resetCode, setResetCode] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [infoMsg, setInfoMsg] = useState('');
  const [serverUrl, setServerUrl] = useState(getApiBaseUrl());
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [bloodGroup, setBloodGroup] = useState('A+');
  const [gender, setGender] = useState('male');
  const [age, setAge] = useState('24');
  const [weight, setWeight] = useState('64');
  const [hemoglobin, setHemoglobin] = useState('14.0');
  const [labName, setLabName] = useState('');
  const [reportRefId, setReportRefId] = useState('');
  const [reportNotes, setReportNotes] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    setServerUrl(getApiBaseUrl());
  }, []);

  const fillDemoDonor = (demoEmail) => {
    setMode('login');
    setEmail(demoEmail);
    setPassword('Demo@1234');
    setError('');
    setInfoMsg('');
  };

  const handleSubmit = async () => {
    setError('');
    setInfoMsg('');
    setLoading(true);
    try {
      await setApiBaseUrl(serverUrl);

      if (mode === 'forgot') {
        if (resetStep === 'request') {
          const res = await apiRequest('/api/auth/forgot-password', {
            method: 'POST',
            body: { email, expectedRole: 'donor' },
          });
          setResetStep('confirm');
          setInfoMsg(
            res.demoResetCode
              ? `${res.message} Sandbox Code: ${res.demoResetCode}`
              : res.message
          );
          if (res.demoResetCode) setResetCode(res.demoResetCode);
        } else {
          const res = await apiRequest('/api/auth/reset-password', {
            method: 'POST',
            body: { email, code: resetCode, newPassword },
          });
          setMode('login');
          setResetStep('request');
          setPassword('');
          setResetCode('');
          setNewPassword('');
          setInfoMsg(res.message);
        }
        return;
      }

      let data;
      if (mode === 'login') {
        data = await apiRequest('/api/auth/login', {
          method: 'POST',
          body: {
            email: email.trim(),
            password,
            expectedRole: 'donor',
          },
        });
      } else {
        if (!name.trim() || !phone.trim() || !email.trim() || !password) {
          throw new Error('Full Name, Phone Number, Email, and Password are required.');
        }
        if (password.length < 6) {
          throw new Error('Password must be at least 6 characters.');
        }
        const numAge = Number(age);
        const numWeight = Number(weight);
        const numHb = Number(hemoglobin);
        if (!Number.isFinite(numAge) || numAge < 1 || !Number.isFinite(numWeight) || numWeight < 1 || !Number.isFinite(numHb) || numHb < 1) {
          throw new Error('Please enter valid numeric values for Age, Weight, and Hemoglobin.');
        }

        data = await apiRequest('/api/auth/register', {
          method: 'POST',
          body: {
            name: name.trim(),
            email: email.trim(),
            phone: phone.trim(),
            password,
            role: 'donor',
            bloodGroup,
            gender,
            age: numAge,
            weight: numWeight,
            hemoglobin: numHb,
            availability: true,
            locationPermission: true,
            coordinates: [73.7652, 18.6495],
            medicalReport: {
              labName: labName.trim(),
              referenceId: reportRefId.trim(),
              notes: reportNotes.trim(),
            },
          },
        });
      }

      await setAuthToken(data.token);
      onAuthenticated(data);
    } catch (err) {
      setError(err.message);
      if (Platform.OS !== 'web') {
        Alert.alert('Authentication Error', err.message);
      }
    } finally {
      setLoading(false);
    }
  };

  const handleTestConnection = async () => {
    setError('');
    setInfoMsg('');
    try {
      await setApiBaseUrl(serverUrl);
      const health = await apiRequest('/api/health');
      setInfoMsg(`Backend connected (${health.database})`);
    } catch (err) {
      setError(`Cannot reach ${serverUrl}: ${err.message}`);
    }
  };

  return (
    <ScrollView contentContainerStyle={styles.container} keyboardShouldPersistTaps="handled">
      <View style={styles.heroCard}>
        <Text style={styles.badge}>BLOODLINK ANDROID DONOR</Text>
        <Text style={styles.title}>Emergency Blood Donor Portal</Text>
        <Text style={styles.subtitle}>
          Manage your eligibility profile, receive nearby emergency alerts in real time, and accept or decline requests securely.
        </Text>
      </View>

      <View style={styles.card}>
        {mode !== 'forgot' && (
          <View style={styles.modeTabs}>
            <TouchableOpacity
              style={[styles.modeTab, mode === 'login' && styles.modeTabActive]}
              onPress={() => {
                setMode('login');
                setError('');
                setInfoMsg('');
              }}
            >
              <Text style={[styles.modeTabText, mode === 'login' && styles.modeTabTextActive]}>
                Sign In
              </Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={[styles.modeTab, mode === 'register' && styles.modeTabActive]}
              onPress={() => {
                setMode('register');
                setError('');
                setInfoMsg('');
              }}
            >
              <Text style={[styles.modeTabText, mode === 'register' && styles.modeTabTextActive]}>
                Register Donor
              </Text>
            </TouchableOpacity>
          </View>
        )}

        {mode === 'forgot' && (
          <Text style={styles.forgotHeader}>Reset Donor Password</Text>
        )}

        {mode === 'login' && (
          <View style={styles.demoRow}>
            <Text style={styles.demoLabel}>Sample Donors (Akurdi/Pune):</Text>
            <View style={styles.demoButtons}>
              <TouchableOpacity
                style={styles.demoChip}
                onPress={() => fillDemoDonor('priya.donor@bloodlink.demo')}
              >
                <Text style={styles.demoChipText}>Priya (A+)</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={styles.demoChip}
                onPress={() => fillDemoDonor('aarav.donor@bloodlink.demo')}
              >
                <Text style={styles.demoChipText}>Aarav (O-)</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={styles.demoChip}
                onPress={() => fillDemoDonor('meera.donor@bloodlink.demo')}
              >
                <Text style={styles.demoChipText}>Meera (Ineligible)</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={styles.demoChip}
                onPress={() => fillDemoDonor('tanvi.pending@bloodlink.demo')}
              >
                <Text style={styles.demoChipText}>Tanvi (Pending Report)</Text>
              </TouchableOpacity>
            </View>
          </View>
        )}

        {Boolean(error) && (
          <View style={styles.errorBox}>
            <Text style={styles.errorText}>{error}</Text>
          </View>
        )}

        {Boolean(infoMsg) && (
          <View style={styles.infoBox}>
            <Text style={styles.infoText}>{infoMsg}</Text>
          </View>
        )}

        {mode === 'register' && (
          <>
            <Text style={styles.label}>Full Name</Text>
            <TextInput
              style={styles.input}
              value={name}
              onChangeText={setName}
              placeholder="Priya Deshmukh"
            />
            <Text style={styles.label}>Phone Number</Text>
            <TextInput
              style={styles.input}
              value={phone}
              onChangeText={setPhone}
              placeholder="+91-9822001102"
              keyboardType="phone-pad"
            />

            <Text style={styles.label}>Blood Group</Text>
            <View style={styles.chipWrap}>
              {BLOOD_GROUPS.map((bg) => (
                <TouchableOpacity
                  key={bg}
                  style={[styles.bgChip, bloodGroup === bg && styles.bgChipActive]}
                  onPress={() => setBloodGroup(bg)}
                >
                  <Text style={[styles.bgChipText, bloodGroup === bg && styles.bgChipTextActive]}>
                    {bg}
                  </Text>
                </TouchableOpacity>
              ))}
            </View>

            <Text style={styles.label}>Gender (for donation interval rule)</Text>
            <View style={styles.chipWrap}>
              {['male', 'female', 'other'].map((g) => (
                <TouchableOpacity
                  key={g}
                  style={[styles.bgChip, gender === g && styles.bgChipActive]}
                  onPress={() => setGender(g)}
                >
                  <Text style={[styles.bgChipText, gender === g && styles.bgChipTextActive]}>
                    {g}
                  </Text>
                </TouchableOpacity>
              ))}
            </View>

            <View style={styles.row3}>
              <View style={styles.col}>
                <Text style={styles.label}>Age</Text>
                <TextInput
                  style={styles.input}
                  value={age}
                  onChangeText={setAge}
                  keyboardType="numeric"
                />
              </View>
              <View style={styles.col}>
                <Text style={styles.label}>Weight (kg)</Text>
                <TextInput
                  style={styles.input}
                  value={weight}
                  onChangeText={setWeight}
                  keyboardType="numeric"
                />
              </View>
              <View style={styles.col}>
                <Text style={styles.label}>Hb (g/dL)</Text>
                <TextInput
                  style={styles.input}
                  value={hemoglobin}
                  onChangeText={setHemoglobin}
                  keyboardType="decimal-pad"
                />
              </View>
            </View>

            <View style={styles.reportBox}>
              <Text style={styles.reportTitle}>Medical Report for Hospital Verification</Text>
              <Text style={styles.reportHint}>
                New donor registrations stay Pending until a hospital verifies your blood/CBC report.
              </Text>
              <Text style={styles.label}>Diagnostic Lab / Hospital Name</Text>
              <TextInput
                style={styles.input}
                value={labName}
                onChangeText={setLabName}
                placeholder="e.g., Ruby Hall Diagnostics, Akurdi"
              />
              <Text style={styles.label}>Lab Report Reference ID</Text>
              <TextInput
                style={styles.input}
                value={reportRefId}
                onChangeText={setReportRefId}
                placeholder="e.g., RHD-2026-88412"
              />
              <Text style={styles.label}>Report Summary / Remarks</Text>
              <TextInput
                style={styles.input}
                value={reportNotes}
                onChangeText={setReportNotes}
                placeholder="CBC + Blood Group report details"
              />
            </View>
          </>
        )}

        <Text style={styles.label}>Email</Text>
        <TextInput
          style={styles.input}
          value={email}
          onChangeText={setEmail}
          placeholder="priya.donor@bloodlink.demo"
          autoCapitalize="none"
          keyboardType="email-address"
        />

        {mode !== 'forgot' && (
          <>
            <View style={styles.rowBetween}>
              <Text style={styles.label}>Password</Text>
              {mode === 'login' && (
                <TouchableOpacity
                  onPress={() => {
                    setMode('forgot');
                    setResetStep('request');
                    setError('');
                    setInfoMsg('');
                  }}
                >
                  <Text style={styles.forgotLink}>Forgot Password?</Text>
                </TouchableOpacity>
              )}
            </View>
            <TextInput
              style={styles.input}
              value={password}
              onChangeText={setPassword}
              placeholder="••••••••"
              secureTextEntry
            />
          </>
        )}

        {mode === 'forgot' && resetStep === 'confirm' && (
          <>
            <Text style={styles.label}>6-Digit Reset Code</Text>
            <TextInput
              style={styles.input}
              value={resetCode}
              onChangeText={setResetCode}
              placeholder="123456"
              keyboardType="numeric"
            />
            <Text style={styles.label}>New Password (min 6 characters)</Text>
            <TextInput
              style={styles.input}
              value={newPassword}
              onChangeText={setNewPassword}
              placeholder="••••••••"
              secureTextEntry
            />
          </>
        )}

        <View style={styles.rowBetween}>
          <Text style={styles.label}>Backend API URL</Text>
          <TouchableOpacity onPress={handleTestConnection}>
            <Text style={styles.forgotLink}>Test Connection</Text>
          </TouchableOpacity>
        </View>
        <TextInput
          style={[styles.input, styles.urlInput]}
          value={serverUrl}
          onChangeText={setServerUrl}
          autoCapitalize="none"
        />

        {Boolean(error) && (
          <View style={[styles.errorBox, { marginTop: 12, marginBottom: 0 }]}>
            <Text style={styles.errorText}>{error}</Text>
          </View>
        )}

        <TouchableOpacity
          style={[styles.submitBtn, loading && styles.submitBtnDisabled]}
          disabled={loading}
          onPress={handleSubmit}
        >
          {loading ? (
            <ActivityIndicator color="#fff" />
          ) : (
            <Text style={styles.submitText}>
              {mode === 'login'
                ? 'Sign In as Donor'
                : mode === 'register'
                ? 'Create Donor Account'
                : resetStep === 'request'
                ? 'Send Reset Code'
                : 'Reset Password'}
            </Text>
          )}
        </TouchableOpacity>

        {mode === 'forgot' && (
          <TouchableOpacity
            style={styles.backBtn}
            onPress={() => {
              setMode('login');
              setResetStep('request');
              setError('');
              setInfoMsg('');
            }}
          >
            <Text style={styles.backBtnText}>Back to Sign In</Text>
          </TouchableOpacity>
        )}
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: {
    padding: 16,
    paddingBottom: 40,
    backgroundColor: '#f8fafc',
  },
  heroCard: {
    backgroundColor: '#be123c',
    borderRadius: 16,
    padding: 20,
    marginBottom: 16,
  },
  badge: {
    color: '#ffe4e6',
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 1,
    marginBottom: 6,
  },
  title: {
    color: '#ffffff',
    fontSize: 22,
    fontWeight: '800',
  },
  subtitle: {
    color: '#ffe4e6',
    fontSize: 13,
    marginTop: 6,
    lineHeight: 19,
  },
  card: {
    backgroundColor: '#ffffff',
    borderRadius: 16,
    padding: 16,
    borderWidth: 1,
    borderColor: '#e2e8f0',
  },
  modeTabs: {
    flexDirection: 'row',
    backgroundColor: '#f1f5f9',
    borderRadius: 10,
    padding: 4,
    marginBottom: 14,
  },
  modeTab: {
    flex: 1,
    paddingVertical: 8,
    alignItems: 'center',
    borderRadius: 8,
  },
  modeTabActive: {
    backgroundColor: '#ffffff',
  },
  modeTabText: {
    fontSize: 13,
    fontWeight: '600',
    color: '#64748b',
  },
  modeTabTextActive: {
    color: '#0f172a',
  },
  demoRow: {
    marginBottom: 14,
    backgroundColor: '#fff1f2',
    padding: 10,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: '#fecdd3',
  },
  demoLabel: {
    fontSize: 11,
    fontWeight: '700',
    color: '#9f1239',
    marginBottom: 6,
  },
  demoButtons: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
  },
  demoChip: {
    backgroundColor: '#ffffff',
    borderColor: '#fda4af',
    borderWidth: 1,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 8,
  },
  demoChipText: {
    fontSize: 12,
    fontWeight: '600',
    color: '#be123c',
  },
  errorBox: {
    backgroundColor: '#fef2f2',
    borderWidth: 1,
    borderColor: '#fecaca',
    padding: 10,
    borderRadius: 8,
    marginBottom: 12,
  },
  errorText: {
    color: '#b91c1c',
    fontSize: 13,
  },
  label: {
    fontSize: 12,
    fontWeight: '600',
    color: '#334155',
    marginBottom: 5,
    marginTop: 8,
  },
  input: {
    borderWidth: 1,
    borderColor: '#cbd5e1',
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 14,
    backgroundColor: '#ffffff',
  },
  urlInput: {
    fontSize: 12,
    color: '#475569',
  },
  chipWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
    marginBottom: 4,
  },
  bgChip: {
    borderWidth: 1,
    borderColor: '#cbd5e1',
    borderRadius: 8,
    paddingHorizontal: 11,
    paddingVertical: 7,
    backgroundColor: '#f8fafc',
  },
  bgChipActive: {
    backgroundColor: '#e11d48',
    borderColor: '#e11d48',
  },
  bgChipText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#334155',
  },
  bgChipTextActive: {
    color: '#ffffff',
  },
  row3: {
    flexDirection: 'row',
    gap: 8,
  },
  col: {
    flex: 1,
  },
  submitBtn: {
    backgroundColor: '#e11d48',
    borderRadius: 10,
    paddingVertical: 13,
    alignItems: 'center',
    marginTop: 18,
  },
  submitBtnDisabled: {
    opacity: 0.65,
  },
  submitText: {
    color: '#ffffff',
    fontSize: 15,
    fontWeight: '700',
  },
  reportBox: {
    marginTop: 12,
    padding: 12,
    borderRadius: 10,
    backgroundColor: '#fffbeb',
    borderWidth: 1,
    borderColor: '#fde68a',
  },
  reportTitle: {
    fontSize: 13,
    fontWeight: '700',
    color: '#92400e',
  },
  reportHint: {
    fontSize: 11,
    color: '#78350f',
    marginTop: 2,
    marginBottom: 4,
  },
  forgotHeader: {
    fontSize: 17,
    fontWeight: '800',
    color: '#0f172a',
    marginBottom: 10,
  },
  rowBetween: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  forgotLink: {
    fontSize: 12,
    fontWeight: '700',
    color: '#e11d48',
    marginTop: 8,
  },
  infoBox: {
    backgroundColor: '#ecfdf5',
    borderWidth: 1,
    borderColor: '#a7f3d0',
    padding: 10,
    borderRadius: 8,
    marginBottom: 12,
  },
  infoText: {
    color: '#065f46',
    fontSize: 13,
  },
  backBtn: {
    marginTop: 10,
    alignItems: 'center',
    paddingVertical: 8,
  },
  backBtnText: {
    fontSize: 13,
    fontWeight: '700',
    color: '#475569',
  },
});
