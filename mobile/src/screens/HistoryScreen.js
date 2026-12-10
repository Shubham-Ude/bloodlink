import React, { useCallback, useEffect, useState } from 'react';
import {
  Alert,
  Platform,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { apiRequest } from '../services/api';

const FILTERS = ['all', 'completed', 'scheduled', 'deferred', 'withdrawn'];

export default function HistoryScreen({
  inbox,
  donationHistory,
  refreshing,
  onRefresh,
}) {
  const [records, setRecords] = useState(donationHistory || []);
  const [summary, setSummary] = useState(null);
  const [filter, setFilter] = useState('all');
  const [loadingRecords, setLoadingRecords] = useState(false);

  const [showAddForm, setShowAddForm] = useState(false);
  const [extHospital, setExtHospital] = useState('');
  const [extUnits, setExtUnits] = useState('1');
  const [extDate, setExtDate] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [cancellingId, setCancellingId] = useState(null);

  const fetchOldRecords = useCallback(
    async (statusFilter = filter) => {
      setLoadingRecords(true);
      try {
        const res = await apiRequest(`/api/donors/history?status=${statusFilter}`);
        setRecords(res.records || []);
        setSummary(res.summary || null);
      } catch (err) {
        console.warn('Fetch history failed:', err.message);
      } finally {
        setLoadingRecords(false);
      }
    },
    [filter]
  );

  useEffect(() => {
    fetchOldRecords(filter);
  }, [filter, fetchOldRecords]);

  const showAlert = (title, message) => {
    if (Platform.OS === 'web') {
      window.alert(`${title}: ${message}`);
    } else {
      Alert.alert(title, message);
    }
  };

  const handleAddExternal = async () => {
    if (!extHospital.trim() || !extDate.trim()) {
      showAlert('Missing Info', 'Enter hospital/blood bank name and past date (YYYY-MM-DD).');
      return;
    }
    setSubmitting(true);
    try {
      await apiRequest('/api/donors/history', {
        method: 'POST',
        body: {
          hospitalName: extHospital.trim(),
          units: Number(extUnits) || 1,
          donatedAt: extDate.trim(),
        },
      });
      setExtHospital('');
      setExtDate('');
      setShowAddForm(false);
      await fetchOldRecords(filter);
      if (onRefresh) onRefresh();
      showAlert('Record Saved', 'Old donation record added and eligibility updated.');
    } catch (err) {
      showAlert('Error', err.message);
    } finally {
      setSubmitting(false);
    }
  };

  const handleCancelMidway = async (item) => {
    setCancellingId(item.requestId);
    try {
      const res = await apiRequest(`/api/requests/${item.requestId}/withdraw`, {
        method: 'POST',
        body: { reason: 'Cancelled midway by donor from history' },
      });
      await fetchOldRecords(filter);
      if (onRefresh) await onRefresh();
      showAlert('Request Cancelled Midway', res.message);
    } catch (err) {
      showAlert('Cancel Failed', err.message);
    } finally {
      setCancellingId(null);
    }
  };

  const respondedRequests = inbox.filter((item) =>
    ['accepted', 'declined', 'withdrawn'].includes(item.responseStatus)
  );

  return (
    <ScrollView
      contentContainerStyle={styles.container}
      refreshControl={
        <RefreshControl
          refreshing={refreshing || loadingRecords}
          onRefresh={() => {
            fetchOldRecords(filter);
            if (onRefresh) onRefresh();
          }}
        />
      }
    >
      {/* Donation Summary KPIs */}
      <View style={styles.summaryCard}>
        <View style={styles.rowBetween}>
          <Text style={styles.sectionTitle}>Old Donation Records</Text>
          <TouchableOpacity
            style={styles.fetchBtn}
            onPress={() => fetchOldRecords(filter)}
          >
            <Text style={styles.fetchBtnText}>
              {loadingRecords ? 'Fetching...' : 'Fetch Records'}
            </Text>
          </TouchableOpacity>
        </View>

        <View style={styles.kpiRow}>
          <View style={styles.kpiItem}>
            <Text style={styles.kpiVal}>{summary?.totalCompleted ?? 0}</Text>
            <Text style={styles.kpiLbl}>Completed</Text>
          </View>
          <View style={styles.kpiItem}>
            <Text style={styles.kpiVal}>{summary?.totalUnitsDonated ?? 0}</Text>
            <Text style={styles.kpiLbl}>Units</Text>
          </View>
          <View style={styles.kpiItem}>
            <Text style={styles.kpiVal}>
              {summary?.lastDonationDate
                ? String(summary.lastDonationDate).slice(0, 10)
                : 'None'}
            </Text>
            <Text style={styles.kpiLbl}>Last Donated</Text>
          </View>
        </View>

        {Boolean(summary?.nextEligibleDate) && (
          <Text style={styles.nextElig}>
            Next Eligible Date ({summary.minGapDays}d rule):{' '}
            {String(summary.nextEligibleDate).slice(0, 10)}
          </Text>
        )}

        <TouchableOpacity
          style={styles.addToggleBtn}
          onPress={() => setShowAddForm((v) => !v)}
        >
          <Text style={styles.addToggleText}>
            {showAddForm ? 'Cancel' : '+ Log Past External Donation Record'}
          </Text>
        </TouchableOpacity>

        {showAddForm && (
          <View style={styles.addForm}>
            <Text style={styles.label}>Hospital / Blood Bank Name</Text>
            <TextInput
              style={styles.input}
              value={extHospital}
              onChangeText={setExtHospital}
              placeholder="e.g., Red Cross Blood Bank, Pune"
            />
            <View style={styles.row2}>
              <View style={{ flex: 2 }}>
                <Text style={styles.label}>Donation Date (YYYY-MM-DD)</Text>
                <TextInput
                  style={styles.input}
                  value={extDate}
                  onChangeText={setExtDate}
                  placeholder="2026-06-15"
                />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={styles.label}>Units</Text>
                <TextInput
                  style={styles.input}
                  value={extUnits}
                  onChangeText={setExtUnits}
                  keyboardType="numeric"
                />
              </View>
            </View>
            <TouchableOpacity
              style={[styles.saveBtn, submitting && { opacity: 0.6 }]}
              disabled={submitting}
              onPress={handleAddExternal}
            >
              <Text style={styles.saveBtnText}>
                {submitting ? 'Saving...' : 'Save Past Record'}
              </Text>
            </TouchableOpacity>
          </View>
        )}
      </View>

      {/* Filter Chips */}
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.filterRow}
      >
        {FILTERS.map((f) => (
          <TouchableOpacity
            key={f}
            style={[styles.filterChip, filter === f && styles.filterChipActive]}
            onPress={() => setFilter(f)}
          >
            <Text style={[styles.filterText, filter === f && styles.filterTextActive]}>
              {f.toUpperCase()}
            </Text>
          </TouchableOpacity>
        ))}
      </ScrollView>

      {records.length === 0 ? (
        <View style={styles.emptyBox}>
          <Text style={styles.emptyText}>No donation records found for &ldquo;{filter}&rdquo;.</Text>
        </View>
      ) : (
        records.map((d, idx) => (
          <View key={d._id || idx} style={styles.card}>
            <View style={styles.rowBetween}>
              <Text style={styles.hospital}>{d.hospitalName}</Text>
              <Text style={styles.group}>{d.bloodGroup}</Text>
            </View>
            <Text style={styles.meta}>
              Date: {String(d.donatedAt).slice(0, 10)} • Units: {d.units} • Status:{' '}
              {String(d.status).toUpperCase()}
            </Text>
          </View>
        ))
      )}

      <Text style={[styles.sectionTitle, { marginTop: 18, marginBottom: 10 }]}>
        Request Response Log ({respondedRequests.length})
      </Text>
      {respondedRequests.length === 0 ? (
        <View style={styles.emptyBox}>
          <Text style={styles.emptyText}>No accepted, withdrawn, or declined requests yet.</Text>
        </View>
      ) : (
        respondedRequests.map((item) => (
          <View key={item.matchId} style={styles.card}>
            <View style={styles.rowBetween}>
              <Text style={styles.hospital}>{item.hospitalName}</Text>
              <Text
                style={[
                  styles.statusBadge,
                  item.responseStatus === 'accepted'
                    ? styles.accepted
                    : item.responseStatus === 'withdrawn'
                    ? styles.withdrawn
                    : styles.declined,
                ]}
              >
                {item.responseStatus.toUpperCase()}
              </Text>
            </View>
            <Text style={styles.meta}>
              Blood Group: {item.bloodGroup} • Request Status: {item.requestStatus.replace('_', ' ')}
            </Text>
            <Text style={styles.meta}>
              Fulfillment: {item.acceptedUnits}/{item.units} unit(s) • Distance: {item.distanceKm} km
            </Text>
            {item.responseStatus === 'accepted' &&
              item.requestStatus !== 'cancelled' &&
              !['donated', 'deferred', 'withdrawn'].includes(item.fulfillmentStage) && (
                <TouchableOpacity
                  style={styles.cancelMidwayBtn}
                  disabled={cancellingId === item.requestId}
                  onPress={() => handleCancelMidway(item)}
                >
                  <Text style={styles.cancelMidwayText}>
                    {cancellingId === item.requestId
                      ? 'Cancelling...'
                      : 'Cancel Request Midway'}
                  </Text>
                </TouchableOpacity>
              )}
          </View>
        ))
      )}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: {
    padding: 16,
    paddingBottom: 32,
  },
  summaryCard: {
    backgroundColor: '#ffffff',
    borderRadius: 14,
    padding: 14,
    borderWidth: 1,
    borderColor: '#e2e8f0',
    marginBottom: 12,
  },
  sectionTitle: {
    fontSize: 16,
    fontWeight: '800',
    color: '#0f172a',
  },
  fetchBtn: {
    backgroundColor: '#fff1f2',
    borderWidth: 1,
    borderColor: '#fda4af',
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 6,
  },
  fetchBtnText: {
    fontSize: 11,
    fontWeight: '700',
    color: '#be123c',
  },
  kpiRow: {
    flexDirection: 'row',
    marginTop: 12,
    paddingTop: 10,
    borderTopWidth: 1,
    borderTopColor: '#f1f5f9',
  },
  kpiItem: {
    flex: 1,
    alignItems: 'center',
  },
  kpiVal: {
    fontSize: 14,
    fontWeight: '800',
    color: '#0f172a',
  },
  kpiLbl: {
    fontSize: 11,
    color: '#64748b',
    marginTop: 2,
  },
  nextElig: {
    marginTop: 10,
    fontSize: 11,
    fontWeight: '600',
    color: '#475569',
    textAlign: 'center',
  },
  addToggleBtn: {
    marginTop: 12,
    backgroundColor: '#f8fafc',
    borderWidth: 1,
    borderColor: '#cbd5e1',
    borderRadius: 10,
    paddingVertical: 9,
    alignItems: 'center',
  },
  addToggleText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#334155',
  },
  addForm: {
    marginTop: 10,
    paddingTop: 10,
    borderTopWidth: 1,
    borderTopColor: '#f1f5f9',
  },
  label: {
    fontSize: 11,
    fontWeight: '600',
    color: '#475569',
    marginTop: 6,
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
    gap: 8,
  },
  saveBtn: {
    backgroundColor: '#be123c',
    borderRadius: 8,
    paddingVertical: 10,
    alignItems: 'center',
    marginTop: 10,
  },
  saveBtnText: {
    color: '#ffffff',
    fontWeight: '700',
    fontSize: 13,
  },
  filterRow: {
    gap: 6,
    marginBottom: 12,
  },
  filterChip: {
    backgroundColor: '#ffffff',
    borderWidth: 1,
    borderColor: '#cbd5e1',
    borderRadius: 999,
    paddingHorizontal: 12,
    paddingVertical: 6,
  },
  filterChipActive: {
    backgroundColor: '#be123c',
    borderColor: '#be123c',
  },
  filterText: {
    fontSize: 11,
    fontWeight: '700',
    color: '#334155',
  },
  filterTextActive: {
    color: '#ffffff',
  },
  emptyBox: {
    backgroundColor: '#ffffff',
    borderRadius: 12,
    padding: 18,
    borderWidth: 1,
    borderColor: '#e2e8f0',
  },
  emptyText: {
    fontSize: 13,
    color: '#64748b',
  },
  card: {
    backgroundColor: '#ffffff',
    borderRadius: 12,
    padding: 14,
    borderWidth: 1,
    borderColor: '#e2e8f0',
    marginBottom: 10,
  },
  rowBetween: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 6,
  },
  hospital: {
    fontSize: 14,
    fontWeight: '700',
    color: '#0f172a',
    flex: 1,
    paddingRight: 8,
  },
  group: {
    fontSize: 13,
    fontWeight: '800',
    color: '#be123c',
  },
  statusBadge: {
    fontSize: 11,
    fontWeight: '800',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 999,
  },
  accepted: {
    backgroundColor: '#dcfce7',
    color: '#166534',
  },
  declined: {
    backgroundColor: '#ffe4e6',
    color: '#9f1239',
  },
  withdrawn: {
    backgroundColor: '#ffedd5',
    color: '#c2410c',
  },
  meta: {
    fontSize: 12,
    color: '#475569',
    marginTop: 2,
  },
  cancelMidwayBtn: {
    marginTop: 10,
    backgroundColor: '#fef2f2',
    borderWidth: 1,
    borderColor: '#fca5a5',
    borderRadius: 9,
    paddingVertical: 8,
    alignItems: 'center',
  },
  cancelMidwayText: {
    fontSize: 12,
    fontWeight: '800',
    color: '#b91c1c',
  },
});
