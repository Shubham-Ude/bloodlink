import assert from 'node:assert/strict';
import test from 'node:test';
import mongoose from 'mongoose';
import { io as ioClient } from 'socket.io-client';
import { createAppServer } from '../src/app.js';
import { seedDatabase } from '../src/seed.js';
import { clearEscalationTimer } from '../src/services/escalationScheduler.js';

let baseUrl;
let httpServer;

test.before(async () => {
  const testDbUri = 'mongodb://127.0.0.1:27017/bloodlink_test';
  await mongoose.connect(testDbUri);
  await seedDatabase({ closeConnection: false });

  const serverBundle = createAppServer();
  httpServer = serverBundle.httpServer;
  await new Promise((resolve) => {
    httpServer.listen(0, '127.0.0.1', () => {
      const addr = httpServer.address();
      baseUrl = `http://127.0.0.1:${addr.port}`;
      resolve();
    });
  });
});

test.after(async () => {
  if (httpServer) {
    await new Promise((resolve) => httpServer.close(resolve));
  }
  await mongoose.connection.dropDatabase();
  await mongoose.disconnect();
});

async function api(path, { method = 'GET', token, body } = {}) {
  const res = await fetch(`${baseUrl}${path}`, {
    method,
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  const data = await res.json();
  return { status: res.status, data };
}

test('Full BloodLink workflow: role separation, matching, privacy redaction, and donor acceptance', async () => {
  const health = await api('/api/health');
  assert.equal(health.status, 200);
  assert.equal(health.data.database, 'connected');

  // Login as hospital and donor
  const hospitalLogin = await api('/api/auth/login', {
    method: 'POST',
    body: { email: 'hospital@bloodlink.demo', password: 'Demo@1234' },
  });
  assert.equal(hospitalLogin.status, 200);
  const hospitalToken = hospitalLogin.data.token;

  const donorLogin = await api('/api/auth/login', {
    method: 'POST',
    body: { email: 'priya.donor@bloodlink.demo', password: 'Demo@1234' },
  });
  assert.equal(donorLogin.status, 200);
  const donorToken = donorLogin.data.token;

  // Role isolation: donor cannot create request or view matches
  const forbiddenCreate = await api('/api/requests', {
    method: 'POST',
    token: donorToken,
    body: { bloodGroup: 'A+', units: 1, urgency: 'critical' },
  });
  assert.equal(forbiddenCreate.status, 403);

  // Role isolation: hospital cannot access donor profile endpoint
  const forbiddenDonorMe = await api('/api/donors/me', {
    token: hospitalToken,
  });
  assert.equal(forbiddenDonorMe.status, 403);

  // Hospital creates emergency A+ blood request
  const createRes = await api('/api/requests', {
    method: 'POST',
    token: hospitalToken,
    body: {
      bloodGroup: 'A+',
      units: 1,
      urgency: 'critical',
      notes: 'Trauma ICU patient',
    },
  });
  assert.equal(createRes.status, 201);
  const requestId = createRes.data.request._id;
  clearEscalationTimer(requestId);

  // Inspect matches: privacy must redact donor contact & location before acceptance
  const matchesBefore = await api(`/api/requests/${requestId}/matches`, {
    token: hospitalToken,
  });
  assert.equal(matchesBefore.status, 200);
  assert.ok(matchesBefore.data.eligibleMatches.length >= 3);
  assert.ok(matchesBefore.data.ineligibleMatches.length >= 1);

  const priyaBefore = matchesBefore.data.eligibleMatches.find(
    (m) => m.donorBloodGroup === 'A+' && m.tier === 1
  );
  assert.ok(priyaBefore);
  assert.equal(priyaBefore.privacyRedacted, true);
  assert.equal(priyaBefore.donorDetails.phone, null);
  assert.equal(priyaBefore.donorDetails.location, null);

  // Check retained reasons on ineligible compatible donors (Meera O+ low Hb, Siddharth A+ recent donation)
  const allReasons = matchesBefore.data.ineligibleMatches.flatMap((m) => m.eligibilityReasons);
  assert.ok(allReasons.some((r) => r.includes('Hemoglobin')));
  assert.ok(allReasons.some((r) => r.includes('90 days')));

  // Donor checks inbox and accepts request
  const inbox = await api('/api/donors/requests', { token: donorToken });
  assert.equal(inbox.status, 200);
  assert.ok(inbox.data.inbox.some((item) => String(item.requestId) === String(requestId)));

  const respondRes = await api(`/api/requests/${requestId}/respond`, {
    method: 'POST',
    token: donorToken,
    body: { decision: 'accepted' },
  });
  assert.equal(respondRes.status, 200);
  assert.equal(respondRes.data.requestStatus, 'fulfilled');

  // Privacy check AFTER acceptance: contact details & exact location are now disclosed
  const matchesAfter = await api(`/api/requests/${requestId}/matches`, {
    token: hospitalToken,
  });
  assert.equal(matchesAfter.status, 200);
  assert.equal(matchesAfter.data.request.escalationStatus, 'stopped_fulfilled');
  const acceptedMatch = matchesAfter.data.eligibleMatches.find(
    (m) => m.responseStatus === 'accepted'
  );
  assert.ok(acceptedMatch);
  assert.equal(acceptedMatch.privacyRedacted, false);
  assert.equal(acceptedMatch.donorDetails.name, 'Priya Deshmukh');
  assert.equal(acceptedMatch.donorDetails.phone, '+91-9822001102');
  assert.ok(Array.isArray(acceptedMatch.donorDetails.location.coordinates));
});

test('Donor registration requires hospital report verification before becoming eligible', async () => {
  const hospitalLogin = await api('/api/auth/login', {
    method: 'POST',
    body: { email: 'hospital@bloodlink.demo', password: 'Demo@1234' },
  });
  const hospitalToken = hospitalLogin.data.token;

  // Newly registered donor submits report details
  const regRes = await api('/api/auth/register', {
    method: 'POST',
    body: {
      name: 'Kiran Jadhav',
      email: `kiran.${Date.now()}@bloodlink.demo`,
      phone: '+91-9822009999',
      password: 'Password123',
      role: 'donor',
      bloodGroup: 'B+',
      gender: 'male',
      age: 26,
      weight: 68,
      hemoglobin: 14.5,
      coordinates: [73.7601, 18.6461],
      medicalReport: {
        labName: 'Deenanath Pathology Lab',
        referenceId: 'DPL-2026-4410',
        notes: 'Hb 14.5 g/dL verified in lab report',
      },
    },
  });
  assert.equal(regRes.status, 201);
  assert.equal(regRes.data.profile.verificationStatus, 'pending');
  assert.equal(regRes.data.eligibility.eligible, false);
  assert.ok(
    regRes.data.eligibility.reasons.some((r) => r.includes('Pending hospital verification'))
  );

  const donorToken = regRes.data.token;
  const newDonorId = regRes.data.profile._id;

  // Donor cannot verify themselves
  const selfVerify = await api(`/api/hospitals/donors/${newDonorId}/verify`, {
    method: 'PATCH',
    token: donorToken,
    body: { status: 'verified' },
  });
  assert.equal(selfVerify.status, 403);

  // Hospital views pending verification queue
  const queueRes = await api('/api/hospitals/donors?status=pending', {
    token: hospitalToken,
  });
  assert.equal(queueRes.status, 200);
  const foundPending = queueRes.data.donors.find((d) => String(d._id) === String(newDonorId));
  assert.ok(foundPending);
  assert.equal(foundPending.metricsEvaluation.eligible, true);
  assert.equal(foundPending.medicalReport.labName, 'Deenanath Pathology Lab');

  // Hospital verifies the donor report
  const verifyRes = await api(`/api/hospitals/donors/${newDonorId}/verify`, {
    method: 'PATCH',
    token: hospitalToken,
    body: { status: 'verified', notes: 'Lab report validated by blood bank officer' },
  });
  assert.equal(verifyRes.status, 200);
  assert.equal(verifyRes.data.donor.verificationStatus, 'verified');
  assert.equal(verifyRes.data.eligibility.eligible, true);

  // Donor checks profile again -> now eligible
  const meAfter = await api('/api/donors/me', { token: donorToken });
  assert.equal(meAfter.status, 200);
  assert.equal(meAfter.data.eligibility.eligible, true);
});

test('Donor who accepts a blood request enters cooldown and cannot accept another request immediately', async () => {
  const hospitalLogin = await api('/api/auth/login', {
    method: 'POST',
    body: { email: 'hospital@bloodlink.demo', password: 'Demo@1234' },
  });
  const hospitalToken = hospitalLogin.data.token;

  const tanviLogin = await api('/api/auth/login', {
    method: 'POST',
    body: { email: 'tanvi.pending@bloodlink.demo', password: 'Demo@1234' },
  });
  assert.equal(tanviLogin.status, 200);
  const tanviToken = tanviLogin.data.token;
  const tanviId = tanviLogin.data.profile._id;

  // Verify Tanvi first
  const verifyRes = await api(`/api/hospitals/donors/${tanviId}/verify`, {
    method: 'PATCH',
    token: hospitalToken,
    body: { status: 'verified', notes: 'Approved for cooldown test' },
  });
  assert.equal(verifyRes.status, 200);

  // Create two requests while Tanvi is eligible so she receives alerts for both
  const req1 = await api('/api/requests', {
    method: 'POST',
    token: hospitalToken,
    body: { bloodGroup: 'A+', units: 1, urgency: 'critical' },
  });
  const req2Pre = await api('/api/requests', {
    method: 'POST',
    token: hospitalToken,
    body: { bloodGroup: 'A+', units: 1, urgency: 'high' },
  });
  clearEscalationTimer(req1.data.request._id);
  clearEscalationTimer(req2Pre.data.request._id);

  // Tanvi accepts Request 1
  const accept1 = await api(`/api/requests/${req1.data.request._id}/respond`, {
    method: 'POST',
    token: tanviToken,
    body: { decision: 'accepted' },
  });
  assert.equal(accept1.status, 200);

  // Tanvi must NOT be able to accept Request 2 that was already in her inbox
  const acceptPre2 = await api(`/api/requests/${req2Pre.data.request._id}/respond`, {
    method: 'POST',
    token: tanviToken,
    body: { decision: 'accepted' },
  });
  assert.equal(acceptPre2.status, 400);

  // Hospital immediately creates Request 3 -> Tanvi must be filtered out as ineligible (120-day gap)
  const req3 = await api('/api/requests', {
    method: 'POST',
    token: hospitalToken,
    body: { bloodGroup: 'A+', units: 1, urgency: 'critical' },
  });
  clearEscalationTimer(req3.data.request._id);

  const req3Matches = await api(`/api/requests/${req3.data.request._id}/matches`, {
    token: hospitalToken,
  });
  assert.equal(
    req3Matches.data.eligibleMatches.some((m) => String(m.donorId) === String(tanviId)),
    false
  );
  const tanviIneligible = req3Matches.data.ineligibleMatches.find(
    (m) => String(m.donorId) === String(tanviId)
  );
  assert.ok(tanviIneligible);
  assert.ok(
    tanviIneligible.eligibilityReasons.some((r) => r.includes('Last donation 0 days ago'))
  );

  // Tanvi's profile eligibility should now show ineligible due to donation interval
  const tanviMe = await api('/api/donors/me', { token: tanviToken });
  assert.equal(tanviMe.data.eligibility.eligible, false);
  assert.ok(
    tanviMe.data.eligibility.reasons.some((r) => r.includes('minimum 120 days'))
  );
});

test('Hospital staff can view and update hospital profile via /api/hospitals/me', async () => {
  const hospitalLogin = await api('/api/auth/login', {
    method: 'POST',
    body: { email: 'hospital@bloodlink.demo', password: 'Demo@1234' },
  });
  const hospitalToken = hospitalLogin.data.token;

  const getRes = await api('/api/hospitals/me', { token: hospitalToken });
  assert.equal(getRes.status, 200);
  assert.equal(getRes.data.user.role, 'hospital');
  assert.ok(getRes.data.profile.hospitalName);
  assert.ok(typeof getRes.data.stats.totalRequests === 'number');

  const putRes = await api('/api/hospitals/me', {
    method: 'PUT',
    token: hospitalToken,
    body: {
      phone: '+91-9822001199',
      address: 'Sector 29, Akurdi, Pune 411044',
    },
  });
  assert.equal(putRes.status, 200);
  assert.equal(putRes.data.user.phone, '+91-9822001199');
  assert.equal(putRes.data.profile.address, 'Sector 29, Akurdi, Pune 411044');

  // Hospital can view individual donor profile with reliability & donation history
  const listRes = await api('/api/hospitals/donors?status=all', { token: hospitalToken });
  assert.equal(listRes.status, 200);
  const aarav = listRes.data.donors.find((d) => d.email === 'aarav.donor@bloodlink.demo');
  assert.ok(aarav);
  const detailRes = await api(`/api/hospitals/donors/${aarav._id}`, { token: hospitalToken });
  assert.equal(detailRes.status, 200);
  assert.equal(detailRes.data.donor.name, 'Aarav Kulkarni');
  assert.ok(Array.isArray(detailRes.data.donor.donationHistory));
});

test('Forgot password, reset password, and change password work end-to-end', async () => {
  const email = 'rohan.donor@bloodlink.demo';

  // Request reset code
  const forgotRes = await api('/api/auth/forgot-password', {
    method: 'POST',
    body: { email, expectedRole: 'donor' },
  });
  assert.equal(forgotRes.status, 200);
  assert.ok(forgotRes.data.demoResetCode);

  // Wrong code fails
  const badReset = await api('/api/auth/reset-password', {
    method: 'POST',
    body: { email, code: '000000', newPassword: 'NewPassword99' },
  });
  assert.equal(badReset.status, 400);

  // Valid code updates password
  const goodReset = await api('/api/auth/reset-password', {
    method: 'POST',
    body: {
      email,
      code: forgotRes.data.demoResetCode,
      newPassword: 'NewPassword99',
    },
  });
  assert.equal(goodReset.status, 200);

  // Old password fails, new password succeeds
  const oldLogin = await api('/api/auth/login', {
    method: 'POST',
    body: { email, password: 'Demo@1234' },
  });
  assert.equal(oldLogin.status, 401);

  const newLogin = await api('/api/auth/login', {
    method: 'POST',
    body: { email, password: 'NewPassword99' },
  });
  assert.equal(newLogin.status, 200);

  // Change password back while authenticated
  const changeRes = await api('/api/auth/change-password', {
    method: 'POST',
    token: newLogin.data.token,
    body: { currentPassword: 'NewPassword99', newPassword: 'Demo@1234' },
  });
  assert.equal(changeRes.status, 200);
});

test('Arrival PIN handshake, journey tracking, post-acceptance chat, deferral re-open, snooze, and overflow relay', async () => {
  const hospitalLogin = await api('/api/auth/login', {
    method: 'POST',
    body: { email: 'hospital@bloodlink.demo', password: 'Demo@1234' },
  });
  const hospitalToken = hospitalLogin.data.token;

  const partnerLogin = await api('/api/auth/login', {
    method: 'POST',
    body: { email: 'lokmanya@bloodlink.demo', password: 'Demo@1234' },
  });
  assert.equal(partnerLogin.status, 200);
  const partnerToken = partnerLogin.data.token;

  const snehaLogin = await api('/api/auth/login', {
    method: 'POST',
    body: { email: 'sneha.donor@bloodlink.demo', password: 'Demo@1234' },
  });
  const snehaToken = snehaLogin.data.token;

  // Snooze blocks eligibility, unsnooze restores it
  const snoozeOn = await api('/api/donors/availability', {
    method: 'PATCH',
    token: snehaToken,
    body: { snoozedHours: 24 },
  });
  assert.equal(snoozeOn.status, 200);
  assert.equal(snoozeOn.data.eligibility.eligible, false);

  const snoozeOff = await api('/api/donors/availability', {
    method: 'PATCH',
    token: snehaToken,
    body: { snoozedHours: 0 },
  });
  assert.equal(snoozeOff.status, 200);
  assert.equal(snoozeOff.data.eligibility.eligible, true);

  // Create B+ request
  const reqRes = await api('/api/requests', {
    method: 'POST',
    token: hospitalToken,
    body: { bloodGroup: 'B+', units: 1, urgency: 'critical' },
  });
  assert.equal(reqRes.status, 201);
  const reqId = reqRes.data.request._id;
  clearEscalationTimer(reqId);

  const preMatches = await api(`/api/requests/${reqId}/matches`, { token: hospitalToken });
  const snehaMatchPre = preMatches.data.eligibleMatches.find(
    (m) => m.donorBloodGroup === 'B+'
  );
  assert.ok(snehaMatchPre);
  assert.equal(snehaMatchPre.arrivalPin, null);
  assert.ok(typeof snehaMatchPre.zoneAngleDeg === 'number');

  // Chat blocked before acceptance
  const chatBlocked = await api(`/api/requests/${reqId}/matches/${snehaMatchPre._id}/chat`, {
    token: hospitalToken,
  });
  assert.equal(chatBlocked.status, 403);

  // Sneha accepts -> receives 4-digit arrivalPin
  const acceptRes = await api(`/api/requests/${reqId}/respond`, {
    method: 'POST',
    token: snehaToken,
    body: { decision: 'accepted' },
  });
  assert.equal(acceptRes.status, 200);
  const pin = acceptRes.data.match.arrivalPin;
  const snehaMatchId = acceptRes.data.match._id;
  assert.match(pin, /^\d{4}$/);

  // Journey updates
  const enRoute = await api(`/api/requests/${reqId}/journey`, {
    method: 'PATCH',
    token: snehaToken,
    body: { stage: 'en_route' },
  });
  assert.equal(enRoute.status, 200);
  assert.equal(enRoute.data.match.fulfillmentStage, 'en_route');

  const arrived = await api(`/api/requests/${reqId}/journey`, {
    method: 'PATCH',
    token: snehaToken,
    body: { stage: 'arrived' },
  });
  assert.equal(arrived.status, 200);
  assert.equal(arrived.data.match.fulfillmentStage, 'arrived');

  // Post-acceptance chat works for both sides
  const chatDonor = await api(`/api/requests/${reqId}/matches/${snehaMatchId}/chat`, {
    method: 'POST',
    token: snehaToken,
    body: { text: 'At reception desk now.' },
  });
  assert.equal(chatDonor.status, 201);
  const chatHosp = await api(`/api/requests/${reqId}/matches/${snehaMatchId}/chat`, {
    method: 'POST',
    token: hospitalToken,
    body: { text: 'Please proceed to Blood Bank Wing B.' },
  });
  assert.equal(chatHosp.status, 201);
  assert.equal(chatHosp.data.messages.length, 2);

  // Wrong PIN rejected, valid PIN completes donation
  const badOutcome = await api(`/api/requests/${reqId}/matches/${snehaMatchId}/outcome`, {
    method: 'POST',
    token: hospitalToken,
    body: { outcome: 'donated', pin: '0000' },
  });
  assert.equal(badOutcome.status, 400);

  const goodOutcome = await api(`/api/requests/${reqId}/matches/${snehaMatchId}/outcome`, {
    method: 'POST',
    token: hospitalToken,
    body: { outcome: 'donated', pin },
  });
  assert.equal(goodOutcome.status, 200);
  assert.equal(goodOutcome.data.match.fulfillmentStage, 'donated');
  assert.equal(goodOutcome.data.match.arrivalPin, null);
  assert.equal(goodOutcome.data.chatLocked, true);

  // Donor inbox should no longer expose arrivalPin once donation is confirmed
  const snehaInboxAfter = await api('/api/donors/requests', { token: snehaToken });
  const completedItem = snehaInboxAfter.data.inbox.find(
    (i) => String(i.requestId) === String(reqId)
  );
  assert.ok(completedItem);
  assert.equal(completedItem.arrivalPin, null);

  // Sending new chat messages after PIN-verified donation is disabled (403)
  const chatAfterDone = await api(`/api/requests/${reqId}/matches/${snehaMatchId}/chat`, {
    method: 'POST',
    token: snehaToken,
    body: { text: 'Trying to send after donation' },
  });
  assert.equal(chatAfterDone.status, 403);
  assert.equal(chatAfterDone.data.chatLocked, true);

  // Preserved chat transcript remains readable (200) for later analysis
  const chatArchive = await api(`/api/requests/${reqId}/matches/${snehaMatchId}/chat`, {
    token: hospitalToken,
  });
  assert.equal(chatArchive.status, 200);
  assert.equal(chatArchive.data.chatLocked, true);
  assert.equal(chatArchive.data.messages.length, 2);

  // Deferral at physical exam re-opens request + Overflow relay reaches partner hospital
  const aaravLogin = await api('/api/auth/login', {
    method: 'POST',
    body: { email: 'aarav.donor@bloodlink.demo', password: 'Demo@1234' },
  });
  const aaravToken = aaravLogin.data.token;

  // Medium urgency respects 24h fatigue cap (Aarav already notified >=2 times across prior tests)
  const reqMedium = await api('/api/requests', {
    method: 'POST',
    token: hospitalToken,
    body: { bloodGroup: 'O-', units: 1, urgency: 'medium' },
  });
  clearEscalationTimer(reqMedium.data.request._id);
  assert.ok(
    reqMedium.data.request.auditLog.some((a) => a.details.includes('fatigue guard'))
  );

  // Critical urgency bypasses fatigue cap so Aarav is notified immediately
  const reqO = await api('/api/requests', {
    method: 'POST',
    token: hospitalToken,
    body: { bloodGroup: 'O-', units: 1, urgency: 'critical' },
  });
  const reqOId = reqO.data.request._id;
  clearEscalationTimer(reqOId);

  const aaravAccept = await api(`/api/requests/${reqOId}/respond`, {
    method: 'POST',
    token: aaravToken,
    body: { decision: 'accepted' },
  });
  assert.equal(aaravAccept.status, 200);

  const deferRes = await api(
    `/api/requests/${reqOId}/matches/${aaravAccept.data.match._id}/outcome`,
    {
      method: 'POST',
      token: hospitalToken,
      body: { outcome: 'deferred', reason: 'Elevated blood pressure at screening' },
    }
  );
  clearEscalationTimer(reqOId);
  assert.equal(deferRes.status, 200);
  assert.equal(deferRes.data.match.fulfillmentStage, 'deferred');
  assert.equal(deferRes.data.request.acceptedUnits, 0);
  assert.equal(deferRes.data.request.status, 'matching');
  assert.ok(
    deferRes.data.request.auditLog.some((a) => a.action === 'DONOR_DEFERRED_REOPENED')
  );

  // Overflow relay to partner hospital
  const relayRes = await api(`/api/requests/${reqOId}/relay`, {
    method: 'POST',
    token: hospitalToken,
  });
  assert.equal(relayRes.status, 200);
  assert.ok(relayRes.data.relayedCount >= 1);

  const partnerRelays = await api('/api/hospitals/relays', { token: partnerToken });
  assert.equal(partnerRelays.status, 200);
  assert.ok(partnerRelays.data.relays.some((r) => String(r._id) === String(reqOId)));
});

test('Live Socket.io location:ping refreshes connected donor GPS coordinates right before ranking', async () => {
  const hospitalLogin = await api('/api/auth/login', {
    method: 'POST',
    body: { email: 'hospital@bloodlink.demo', password: 'Demo@1234' },
  });
  const hospitalToken = hospitalLogin.data.token;

  // Kabir is originally ~18.5 km away in Shivajinagar (Tier 3)
  const kabirLogin = await api('/api/auth/login', {
    method: 'POST',
    body: { email: 'kabir.donor@bloodlink.demo', password: 'Demo@1234' },
  });
  assert.equal(kabirLogin.status, 200);
  const kabirToken = kabirLogin.data.token;
  const kabirId = kabirLogin.data.profile._id;

  const donorSocket = ioClient(baseUrl, {
    auth: { token: kabirToken },
    transports: ['websocket'],
  });

  await new Promise((resolve, reject) => {
    donorSocket.on('socket:connected', resolve);
    donorSocket.on('connect_error', reject);
  });

  let pingReceived = false;
  donorSocket.on('location:ping', ({ requestId }) => {
    pingReceived = true;
    // Kabir moved right next to Sahyadri Hospital in Akurdi!
    donorSocket.emit('location:pong', {
      requestId,
      coordinates: [73.759, 18.646],
      accuracyMeters: 12,
    });
  });

  const reqRes = await api('/api/requests', {
    method: 'POST',
    token: hospitalToken,
    body: { bloodGroup: 'AB+', units: 1, urgency: 'critical' },
  });
  clearEscalationTimer(reqRes.data.request._id);

  donorSocket.disconnect();

  assert.equal(reqRes.status, 201);
  assert.equal(pingReceived, true);
  assert.ok(
    reqRes.data.request.auditLog.some((a) => a.action === 'LIVE_GPS_PING')
  );

  const matchesRes = await api(`/api/requests/${reqRes.data.request._id}/matches`, {
    token: hospitalToken,
  });
  const kabirMatch = matchesRes.data.eligibleMatches.find(
    (m) => String(m.donorId) === String(kabirId)
  );
  assert.ok(kabirMatch);
  assert.ok(kabirMatch.distanceKm < 1);
  assert.equal(kabirMatch.tier, 1);
  assert.equal(kabirMatch.locationFreshness, 'live');
});

test('Background significant-movement update and fresh GPS distance guard on Accept', async () => {
  const hospitalLogin = await api('/api/auth/login', {
    method: 'POST',
    body: { email: 'hospital@bloodlink.demo', password: 'Demo@1234' },
  });
  const hospitalToken = hospitalLogin.data.token;

  const vikramLogin = await api('/api/auth/login', {
    method: 'POST',
    body: { email: 'vikram.donor@bloodlink.demo', password: 'Demo@1234' },
  });
  const vikramToken = vikramLogin.data.token;

  // Simulate background significant movement update bringing Vikram into Tier 1
  const bgUpdate = await api('/api/donors/availability', {
    method: 'PATCH',
    token: vikramToken,
    body: {
      coordinates: [73.760, 18.647],
      accuracyMeters: 22,
      source: 'background_significant_move',
    },
  });
  assert.equal(bgUpdate.status, 200);
  assert.equal(bgUpdate.data.profile.locationSource, 'background_significant_move');

  const reqRes = await api('/api/requests', {
    method: 'POST',
    token: hospitalToken,
    body: { bloodGroup: 'A+', units: 1, urgency: 'critical' },
  });
  const reqId = reqRes.data.request._id;
  clearEscalationTimer(reqId);

  // Vikram taps Accept while his live GPS shows he traveled > 100 km away (Mumbai)
  const farAccept = await api(`/api/requests/${reqId}/respond`, {
    method: 'POST',
    token: vikramToken,
    body: {
      decision: 'accepted',
      coordinates: [72.8777, 19.076],
      accuracyMeters: 15,
    },
  });
  assert.equal(farAccept.status, 400);
  assert.equal(farAccept.data.outOfRange, true);

  // Request stays matching for closer donors and logs ACCEPTANCE_BLOCKED_DISTANCE
  const matchesAfter = await api(`/api/requests/${reqId}/matches`, {
    token: hospitalToken,
  });
  assert.equal(matchesAfter.data.request.status, 'matching');
  assert.ok(
    matchesAfter.data.request.auditLog.some(
      (a) => a.action === 'ACCEPTANCE_BLOCKED_DISTANCE'
    )
  );
});

test('Concurrent Accept requests on a 1-unit request allow only one donor via atomic lock', async () => {
  const hospitalLogin = await api('/api/auth/login', {
    method: 'POST',
    body: { email: 'hospital@bloodlink.demo', password: 'Demo@1234' },
  });
  const hospitalToken = hospitalLogin.data.token;

  // Move Ananya into Tier 1 so both Rohan (O+) and Ananya (O-) are Tier 1 notified for O+
  const rohanLogin = await api('/api/auth/login', {
    method: 'POST',
    body: { email: 'rohan.donor@bloodlink.demo', password: 'Demo@1234' },
  });
  const ananyaLogin = await api('/api/auth/login', {
    method: 'POST',
    body: { email: 'ananya.donor@bloodlink.demo', password: 'Demo@1234' },
  });
  const rohanToken = rohanLogin.data.token;
  const ananyaToken = ananyaLogin.data.token;

  await api('/api/donors/availability', {
    method: 'PATCH',
    token: ananyaToken,
    body: { coordinates: [73.760, 18.647] },
  });

  const reqRes = await api('/api/requests', {
    method: 'POST',
    token: hospitalToken,
    body: { bloodGroup: 'O+', units: 1, urgency: 'critical' },
  });
  const reqId = reqRes.data.request._id;
  clearEscalationTimer(reqId);

  // Fire both Accept calls simultaneously
  const [res1, res2] = await Promise.all([
    api(`/api/requests/${reqId}/respond`, {
      method: 'POST',
      token: rohanToken,
      body: { decision: 'accepted' },
    }),
    api(`/api/requests/${reqId}/respond`, {
      method: 'POST',
      token: ananyaToken,
      body: { decision: 'accepted' },
    }),
  ]);

  const statuses = [res1.status, res2.status].sort((a, b) => a - b);
  assert.deepEqual(statuses, [200, 409]);

  const matchesFinal = await api(`/api/requests/${reqId}/matches`, {
    token: hospitalToken,
  });
  assert.equal(matchesFinal.data.request.acceptedUnits, 1);
  assert.equal(matchesFinal.data.request.status, 'fulfilled');
  const acceptedCount = matchesFinal.data.eligibleMatches.filter(
    (m) => m.responseStatus === 'accepted'
  ).length;
  assert.equal(acceptedCount, 1);
});

test('Old donation records fetch/log and midway donor withdrawal reopen slot, preserve chat archive, and restore cooldown', async () => {
  const hospitalLogin = await api('/api/auth/login', {
    method: 'POST',
    body: { email: 'hospital@bloodlink.demo', password: 'Demo@1234' },
  });
  const hospitalToken = hospitalLogin.data.token;

  const vikramLogin = await api('/api/auth/login', {
    method: 'POST',
    body: { email: 'vikram.donor@bloodlink.demo', password: 'Demo@1234' },
  });
  assert.equal(vikramLogin.status, 200);
  const vikramToken = vikramLogin.data.token;

  await api('/api/donors/availability', {
    method: 'PATCH',
    token: vikramToken,
    body: { coordinates: [73.760, 18.647], accuracyMeters: 15, available: true },
  });

  // 1. Log an old external donation (150 days ago so donor remains eligible)
  const pastDate = new Date(Date.now() - 150 * 24 * 60 * 60 * 1000).toISOString();
  const addPastRes = await api('/api/donors/history', {
    method: 'POST',
    token: vikramToken,
    body: {
      hospitalName: 'Red Cross Pune Archive',
      bloodGroup: vikramLogin.data.profile.bloodGroup,
      units: 1,
      donatedAt: pastDate,
    },
  });
  assert.equal(addPastRes.status, 201);
  assert.equal(addPastRes.data.eligibility.eligible, true);

  // 2. Fetch old donation records on donor & hospital portals
  const donorHistory = await api('/api/donors/history?status=completed', {
    token: vikramToken,
  });
  assert.equal(donorHistory.status, 200);
  assert.ok(
    donorHistory.data.records.some((r) => r.hospitalName === 'Red Cross Pune Archive')
  );
  assert.ok(donorHistory.data.summary.totalCompleted >= 1);

  const hospitalDonations = await api('/api/hospitals/donations?status=completed', {
    token: hospitalToken,
  });
  assert.equal(hospitalDonations.status, 200);
  assert.ok(
    hospitalDonations.data.records.some((r) => r.hospitalName === 'Red Cross Pune Archive')
  );

  // 3. Create request, donor accepts, exchanges chat, then withdraws midway
  const reqRes = await api('/api/requests', {
    method: 'POST',
    token: hospitalToken,
    body: { bloodGroup: 'A+', units: 1, urgency: 'critical' },
  });
  const reqId = reqRes.data.request._id;
  clearEscalationTimer(reqId);

  const acceptRes = await api(`/api/requests/${reqId}/respond`, {
    method: 'POST',
    token: vikramToken,
    body: { decision: 'accepted', coordinates: [73.760, 18.647], accuracyMeters: 15 },
  });
  assert.equal(acceptRes.status, 200);
  const matchId = acceptRes.data.match._id;
  assert.ok(acceptRes.data.match.arrivalPin);

  const chatPost = await api(`/api/requests/${reqId}/matches/${matchId}/chat`, {
    method: 'POST',
    token: vikramToken,
    body: { text: 'On my way, stuck near Wakad bridge.' },
  });
  assert.equal(chatPost.status, 201);

  const withdrawRes = await api(`/api/requests/${reqId}/withdraw`, {
    method: 'POST',
    token: vikramToken,
    body: { reason: 'Unexpected family emergency' },
  });
  clearEscalationTimer(reqId);

  assert.equal(withdrawRes.status, 200);
  assert.equal(withdrawRes.data.acceptedUnits, 0);
  assert.equal(withdrawRes.data.requestStatus, 'matching');
  assert.equal(withdrawRes.data.match.responseStatus, 'withdrawn');
  assert.equal(withdrawRes.data.match.fulfillmentStage, 'withdrawn');
  assert.equal(withdrawRes.data.match.arrivalPin, '');

  // Chat archive remains readable (locked), new messages blocked
  const chatReadAfter = await api(`/api/requests/${reqId}/matches/${matchId}/chat`, {
    token: hospitalToken,
  });
  assert.equal(chatReadAfter.status, 200);
  assert.equal(chatReadAfter.data.chatLocked, true);
  assert.ok(
    chatReadAfter.data.messages.some((m) =>
      m.text.includes('stuck near Wakad bridge')
    )
  );

  const chatBlockedPost = await api(`/api/requests/${reqId}/matches/${matchId}/chat`, {
    method: 'POST',
    token: hospitalToken,
    body: { text: 'Message after withdrawal' },
  });
  assert.equal(chatBlockedPost.status, 403);

  // Request audit log records withdrawal + donor cooldown is restored to pastDate
  const matchesAfter = await api(`/api/requests/${reqId}/matches`, {
    token: hospitalToken,
  });
  assert.ok(
    matchesAfter.data.request.auditLog.some(
      (a) => a.action === 'DONOR_WITHDRAWN_REOPENED'
    )
  );

  const donorAfter = await api('/api/donors/me', { token: vikramToken });
  assert.equal(
    new Date(donorAfter.data.profile.lastDonationDate).toISOString(),
    pastDate
  );
  assert.equal(donorAfter.data.eligibility.eligible, true);

  const withdrawnHistory = await api('/api/donors/history?status=withdrawn', {
    token: vikramToken,
  });
  assert.equal(withdrawnHistory.status, 200);
  assert.ok(
    withdrawnHistory.data.records.some((r) => String(r.requestId) === String(reqId))
  );
});

test('Hospital can cancel an accepted request prior to PIN-confirmed donation and safely restore donor eligibility', async () => {
  const hospitalLogin = await api('/api/auth/login', {
    method: 'POST',
    body: { email: 'hospital@bloodlink.demo', password: 'Demo@1234' },
  });
  const hospitalToken = hospitalLogin.data.token;

  const vikramLogin = await api('/api/auth/login', {
    method: 'POST',
    body: { email: 'vikram.donor@bloodlink.demo', password: 'Demo@1234' },
  });
  const vikramToken = vikramLogin.data.token;
  const previousLastDonation = vikramLogin.data.profile.lastDonationDate;

  const reqRes = await api('/api/requests', {
    method: 'POST',
    token: hospitalToken,
    body: { bloodGroup: 'A+', units: 1, urgency: 'high' },
  });
  const reqId = reqRes.data.request._id;
  clearEscalationTimer(reqId);

  const acceptRes = await api(`/api/requests/${reqId}/respond`, {
    method: 'POST',
    token: vikramToken,
    body: { decision: 'accepted', coordinates: [73.760, 18.647], accuracyMeters: 15 },
  });
  assert.equal(acceptRes.status, 200);
  const matchId = acceptRes.data.match._id;

  // Request status is now 'fulfilled' due to pending acceptance, but NOT donated yet
  const cancelRes = await api(`/api/requests/${reqId}/cancel`, {
    method: 'PATCH',
    token: hospitalToken,
    body: { reason: 'Arranged from blood bank reserve' },
  });
  assert.equal(cancelRes.status, 200);
  assert.equal(cancelRes.data.request.status, 'cancelled');
  assert.equal(cancelRes.data.request.acceptedUnits, 0);

  // Donor cooldown is restored so Vikram stays eligible
  const donorAfter = await api('/api/donors/me', { token: vikramToken });
  assert.equal(donorAfter.data.eligibility.eligible, true);
  assert.equal(
    new Date(donorAfter.data.profile.lastDonationDate).toISOString(),
    new Date(previousLastDonation).toISOString()
  );

  // Chat archive locked
  const chatRead = await api(`/api/requests/${reqId}/matches/${matchId}/chat`, {
    token: vikramToken,
  });
  assert.equal(chatRead.status, 200);
  assert.equal(chatRead.data.chatLocked, true);
});
