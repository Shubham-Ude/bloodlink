import { Router } from 'express';
import { authenticate, requireRole } from '../middleware/auth.js';
import { BloodRequest } from '../models/BloodRequest.js';
import { DonorProfile } from '../models/DonorProfile.js';
import { Hospital } from '../models/Hospital.js';
import { User } from '../models/User.js';
import { evaluateDonorEligibility } from '../services/eligibilityEngine.js';
import { emitDonorUpdate, emitToAllHospitals } from '../services/notificationService.js';

const router = Router();

router.use(authenticate, requireRole('hospital'));

/**
 * Retrieve signed-in hospital staff & hospital profile with operational stats.
 */
router.get('/me', async (req, res) => {
  try {
    const hospital = await Hospital.findOne({ userId: req.user._id }).lean();
    if (!hospital) {
      return res.status(404).json({ error: 'Hospital profile not found' });
    }

    const [totalRequests, fulfilledRequests, verifiedDonors, pendingDonors] = await Promise.all([
      BloodRequest.countDocuments({ hospitalId: hospital._id }),
      BloodRequest.countDocuments({ hospitalId: hospital._id, status: 'fulfilled' }),
      DonorProfile.countDocuments({ verificationStatus: 'verified' }),
      DonorProfile.countDocuments({ verificationStatus: 'pending' }),
    ]);

    return res.json({
      user: req.user,
      profile: hospital,
      stats: {
        totalRequests,
        fulfilledRequests,
        verifiedDonors,
        pendingDonors,
      },
    });
  } catch (err) {
    console.error('[Hospitals] GET /me error:', err);
    return res.status(500).json({ error: 'Failed to load hospital profile' });
  }
});

/**
 * Update signed-in hospital staff & hospital profile details.
 */
router.put('/me', async (req, res) => {
  try {
    const hospital = await Hospital.findOne({ userId: req.user._id });
    if (!hospital) {
      return res.status(404).json({ error: 'Hospital profile not found' });
    }

    const { name, phone, hospitalName, address, coordinates } = req.body;

    if (name || phone) {
      await User.updateOne(
        { _id: req.user._id },
        {
          ...(name ? { name: String(name).trim() } : {}),
          ...(phone ? { phone: String(phone).trim() } : {}),
        }
      );
    }

    if (hospitalName !== undefined) {
      const trimmed = String(hospitalName).trim();
      if (!trimmed) {
        return res.status(400).json({ error: 'hospitalName cannot be empty' });
      }
      hospital.hospitalName = trimmed;
    }

    if (address !== undefined) {
      hospital.address = String(address).trim();
    }

    if (Array.isArray(coordinates) && coordinates.length === 2) {
      hospital.location = {
        type: 'Point',
        coordinates: coordinates.map(Number),
      };
    }

    await hospital.save();
    const updatedUser = await User.findById(req.user._id).select('-passwordHash').lean();

    return res.json({
      user: updatedUser,
      profile: hospital,
    });
  } catch (err) {
    console.error('[Hospitals] PUT /me error:', err);
    return res.status(500).json({ error: 'Failed to update hospital profile' });
  }
});

/**
 * List donor profiles and their submitted medical reports for hospital verification.
 * Supports ?status=pending|verified|rejected|all
 */
router.get('/donors', async (req, res) => {
  try {
    const statusFilter = String(req.query.status || 'all').toLowerCase();
    const query = {};
    if (['pending', 'verified', 'rejected'].includes(statusFilter)) {
      query.verificationStatus = statusFilter;
    }

    const profiles = await DonorProfile.find(query)
      .sort({ createdAt: -1 })
      .lean();

    const userIds = profiles.map((p) => p.userId);
    const users = await User.find({ _id: { $in: userIds } })
      .select('name email phone createdAt')
      .lean();
    const userMap = new Map(users.map((u) => [String(u._id), u]));

    const statusOrder = { pending: 0, rejected: 1, verified: 2 };

    const donors = profiles
      .map((profile) => {
        const user = userMap.get(String(profile.userId));
        return {
          _id: profile._id,
          userId: profile.userId,
          name: user?.name || 'Donor',
          email: user?.email || '',
          phone: user?.phone || '',
          bloodGroup: profile.bloodGroup,
          gender: profile.gender,
          age: profile.age,
          weight: profile.weight,
          hemoglobin: profile.hemoglobin,
          lastDonationDate: profile.lastDonationDate,
          conditions: profile.conditions,
          availability: profile.availability,
          locationPermission: profile.locationPermission,
          areaLabel: profile.areaLabel,
          verificationStatus: profile.verificationStatus || 'pending',
          medicalReport: profile.medicalReport || {},
          verifiedByHospitalName: profile.verifiedByHospitalName || '',
          verifiedAt: profile.verifiedAt || null,
          verificationNotes: profile.verificationNotes || '',
          totalNotified: profile.totalNotified ?? 0,
          totalAccepted: profile.totalAccepted ?? 0,
          totalDeclined: profile.totalDeclined ?? 0,
          donationHistory: profile.donationHistory || [],
          metricsEvaluation: evaluateDonorEligibility(profile, new Date(), {
            skipHospitalVerification: true,
          }),
          fullEligibility: evaluateDonorEligibility(profile),
          createdAt: profile.createdAt,
        };
      })
      .sort((a, b) => {
        const oa = statusOrder[a.verificationStatus] ?? 3;
        const ob = statusOrder[b.verificationStatus] ?? 3;
        if (oa !== ob) return oa - ob;
        return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
      });

    const allCounts = await DonorProfile.aggregate([
      { $group: { _id: '$verificationStatus', count: { $sum: 1 } } },
    ]);
    const counts = { pending: 0, verified: 0, rejected: 0 };
    for (const row of allCounts) {
      if (row._id in counts) counts[row._id] = row.count;
    }

    return res.json({ donors, counts });
  } catch (err) {
    console.error('[Hospitals] GET /donors error:', err);
    return res.status(500).json({ error: 'Failed to load donor verification queue' });
  }
});

/**
 * View a single donor's full profile, screening breakdown, report, and donation history.
 */
router.get('/donors/:donorId', async (req, res) => {
  try {
    const profile = await DonorProfile.findById(req.params.donorId).lean();
    if (!profile) {
      return res.status(404).json({ error: 'Donor profile not found' });
    }

    const user = await User.findById(profile.userId)
      .select('name email phone createdAt')
      .lean();

    return res.json({
      donor: {
        _id: profile._id,
        userId: profile.userId,
        name: user?.name || 'Donor',
        email: user?.email || '',
        phone: user?.phone || '',
        bloodGroup: profile.bloodGroup,
        gender: profile.gender,
        age: profile.age,
        weight: profile.weight,
        hemoglobin: profile.hemoglobin,
        lastDonationDate: profile.lastDonationDate,
        conditions: profile.conditions,
        availability: profile.availability,
        locationPermission: profile.locationPermission,
        areaLabel: profile.areaLabel,
        verificationStatus: profile.verificationStatus || 'pending',
        medicalReport: profile.medicalReport || {},
        verifiedByHospitalName: profile.verifiedByHospitalName || '',
        verifiedAt: profile.verifiedAt || null,
        verificationNotes: profile.verificationNotes || '',
        totalNotified: profile.totalNotified ?? 0,
        totalAccepted: profile.totalAccepted ?? 0,
        totalDeclined: profile.totalDeclined ?? 0,
        donationHistory: profile.donationHistory || [],
        metricsEvaluation: evaluateDonorEligibility(profile, new Date(), {
          skipHospitalVerification: true,
        }),
        fullEligibility: evaluateDonorEligibility(profile),
        createdAt: profile.createdAt,
      },
    });
  } catch (err) {
    console.error('[Hospitals] GET /donors/:donorId error:', err);
    return res.status(500).json({ error: 'Failed to load donor profile' });
  }
});

/**
 * Hospital verifies or rejects a donor's submitted medical report.
 */
router.patch('/donors/:donorId/verify', async (req, res) => {
  try {
    const { status, notes = '' } = req.body;
    if (!['verified', 'rejected'].includes(status)) {
      return res.status(400).json({ error: 'status must be verified or rejected' });
    }

    const hospital = await Hospital.findOne({ userId: req.user._id }).lean();
    if (!hospital) {
      return res.status(404).json({ error: 'Hospital profile not found' });
    }

    const donorProfile = await DonorProfile.findById(req.params.donorId);
    if (!donorProfile) {
      return res.status(404).json({ error: 'Donor profile not found' });
    }

    donorProfile.verificationStatus = status;
    donorProfile.verifiedByHospitalId = hospital._id;
    donorProfile.verifiedByHospitalName = hospital.hospitalName;
    donorProfile.verifiedAt = new Date();
    donorProfile.verificationNotes = String(notes || '').trim();
    await donorProfile.save();

    const eligibility = evaluateDonorEligibility(donorProfile);

    emitDonorUpdate(donorProfile.userId, 'donor:verification_updated', {
      verificationStatus: donorProfile.verificationStatus,
      verifiedByHospitalName: donorProfile.verifiedByHospitalName,
      verifiedAt: donorProfile.verifiedAt,
      verificationNotes: donorProfile.verificationNotes,
      eligibility,
    });

    emitToAllHospitals('donor:verification_updated', {
      donorId: String(donorProfile._id),
      verificationStatus: donorProfile.verificationStatus,
    });

    return res.json({
      donor: donorProfile,
      eligibility,
    });
  } catch (err) {
    console.error('[Hospitals] PATCH /donors/:donorId/verify error:', err);
    return res.status(500).json({ error: 'Failed to update donor verification status' });
  }
});

/**
 * Retrieve incoming overflow relay requests sent by nearby partner hospitals.
 */
router.get('/relays', async (req, res) => {
  try {
    const hospital = await Hospital.findOne({ userId: req.user._id }).lean();
    if (!hospital) {
      return res.status(404).json({ error: 'Hospital profile not found' });
    }

    const relayedRequests = await BloodRequest.find({
      'relayedHospitals.hospitalId': hospital._id,
    })
      .sort({ updatedAt: -1 })
      .lean();

    const originHospitalIds = relayedRequests.map((r) => r.hospitalId);
    const originHospitals = await Hospital.find({ _id: { $in: originHospitalIds } }).lean();
    const originMap = new Map(originHospitals.map((h) => [String(h._id), h]));

    const relays = relayedRequests.map((r) => {
      const origin = originMap.get(String(r.hospitalId));
      const relayInfo = (r.relayedHospitals || []).find(
        (rh) => String(rh.hospitalId) === String(hospital._id)
      );
      return {
        _id: r._id,
        bloodGroup: r.bloodGroup,
        units: r.units,
        acceptedUnits: r.acceptedUnits,
        urgency: r.urgency,
        status: r.status,
        notes: r.notes,
        originHospitalName: origin?.hospitalName || 'Partner Hospital',
        originHospitalAddress: origin?.address || '',
        distanceKm: relayInfo?.distanceKm ?? 0,
        relayedAt: relayInfo?.relayedAt || r.updatedAt,
      };
    });

    return res.json({ relays });
  } catch (err) {
    console.error('[Hospitals] GET /relays error:', err);
    return res.status(500).json({ error: 'Failed to load partner relays' });
  }
});

/**
 * Fetch old/historical donation records across donors (filterable by status and bloodGroup)
 * for hospital audit and past donation review.
 */
router.get('/donations', async (req, res) => {
  try {
    const statusFilter = String(req.query.status || 'all').toLowerCase();
    const groupFilter = String(req.query.bloodGroup || 'all');

    const profiles = await DonorProfile.find({
      'donationHistory.0': { $exists: true },
    }).lean();

    const userIds = profiles.map((p) => p.userId);
    const users = await User.find({ _id: { $in: userIds } })
      .select('name email phone')
      .lean();
    const userMap = new Map(users.map((u) => [String(u._id), u]));

    const allRecords = [];
    for (const p of profiles) {
      const user = userMap.get(String(p.userId));
      for (const h of p.donationHistory || []) {
        allRecords.push({
          _id: h._id,
          donorId: p._id,
          donorName: user?.name || 'Verified Donor',
          donorBloodGroup: p.bloodGroup,
          requestId: h.requestId || null,
          hospitalName: h.hospitalName,
          bloodGroup: h.bloodGroup,
          units: h.units || 1,
          donatedAt: h.donatedAt,
          status: h.status || 'completed',
        });
      }
    }

    allRecords.sort(
      (a, b) => new Date(b.donatedAt).getTime() - new Date(a.donatedAt).getTime()
    );

    const records = allRecords.filter((r) => {
      if (statusFilter !== 'all' && r.status !== statusFilter) return false;
      if (groupFilter !== 'all' && r.bloodGroup !== groupFilter) return false;
      return true;
    });

    const summary = {
      total: allRecords.length,
      completed: allRecords.filter((r) => r.status === 'completed').length,
      scheduled: allRecords.filter((r) => r.status === 'scheduled').length,
      deferred: allRecords.filter((r) => r.status === 'deferred').length,
      withdrawn: allRecords.filter((r) => r.status === 'withdrawn').length,
    };

    return res.json({ records, summary });
  } catch (err) {
    console.error('[Hospitals] GET /donations error:', err);
    return res.status(500).json({ error: 'Failed to fetch donation records' });
  }
});

export default router;
