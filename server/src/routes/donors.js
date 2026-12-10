import { Router } from 'express';
import { authenticate, requireRole } from '../middleware/auth.js';
import { BloodRequest } from '../models/BloodRequest.js';
import { DonorMatch } from '../models/DonorMatch.js';
import { BLOOD_GROUPS, DonorProfile } from '../models/DonorProfile.js';
import { Hospital } from '../models/Hospital.js';
import { User } from '../models/User.js';
import { evaluateDonorEligibility } from '../services/eligibilityEngine.js';
import { emitToAllHospitals } from '../services/notificationService.js';

const router = Router();

router.use(authenticate, requireRole('donor'));

router.get('/me', async (req, res) => {
  try {
    const profile = await DonorProfile.findOne({ userId: req.user._id }).lean();
    if (!profile) {
      return res.status(404).json({ error: 'Donor profile not found' });
    }

    const eligibility = evaluateDonorEligibility(profile);
    return res.json({
      user: req.user,
      profile,
      eligibility,
    });
  } catch (err) {
    console.error('[Donors] GET /me error:', err);
    return res.status(500).json({ error: 'Failed to retrieve donor profile' });
  }
});

router.put('/me', async (req, res) => {
  try {
    const profile = await DonorProfile.findOne({ userId: req.user._id });
    if (!profile) {
      return res.status(404).json({ error: 'Donor profile not found' });
    }

    const {
      name,
      phone,
      bloodGroup,
      gender,
      age,
      weight,
      hemoglobin,
      lastDonationDate,
      conditions,
      availability,
      locationPermission,
      areaLabel,
      coordinates,
      medicalReport,
    } = req.body;

    if (name || phone) {
      await User.updateOne(
        { _id: req.user._id },
        {
          ...(name ? { name: String(name).trim() } : {}),
          ...(phone ? { phone: String(phone).trim() } : {}),
        }
      );
    }

    let requiresReverification = false;

    if (bloodGroup !== undefined) {
      if (!BLOOD_GROUPS.includes(bloodGroup)) {
        return res.status(400).json({ error: 'Invalid bloodGroup' });
      }
      if (profile.bloodGroup !== bloodGroup) requiresReverification = true;
      profile.bloodGroup = bloodGroup;
    }

    if (gender !== undefined) {
      if (profile.gender !== gender) requiresReverification = true;
      profile.gender = gender;
    }
    if (age !== undefined) {
      if (profile.age !== Number(age)) requiresReverification = true;
      profile.age = Number(age);
    }
    if (weight !== undefined) {
      if (profile.weight !== Number(weight)) requiresReverification = true;
      profile.weight = Number(weight);
    }
    if (hemoglobin !== undefined) {
      if (profile.hemoglobin !== Number(hemoglobin)) requiresReverification = true;
      profile.hemoglobin = Number(hemoglobin);
    }
    if (lastDonationDate !== undefined) {
      const nextDate = lastDonationDate ? new Date(lastDonationDate) : null;
      const prevStr = profile.lastDonationDate ? profile.lastDonationDate.toISOString().slice(0, 10) : null;
      const nextStr = nextDate && !Number.isNaN(nextDate.getTime()) ? nextDate.toISOString().slice(0, 10) : null;
      if (prevStr !== nextStr) requiresReverification = true;
      profile.lastDonationDate = nextDate;
    }
    if (conditions !== undefined && typeof conditions === 'object') {
      const existingCond = profile.conditions.toObject?.() ?? profile.conditions;
      const merged = { ...existingCond, ...conditions };
      if (JSON.stringify(existingCond) !== JSON.stringify(merged)) {
        requiresReverification = true;
      }
      profile.conditions = merged;
    }
    if (medicalReport !== undefined && typeof medicalReport === 'object') {
      const prevReport = profile.medicalReport?.toObject?.() ?? profile.medicalReport ?? {};
      const nextReport = {
        labName: medicalReport.labName !== undefined ? String(medicalReport.labName).trim() : (prevReport.labName || ''),
        referenceId: medicalReport.referenceId !== undefined ? String(medicalReport.referenceId).trim() : (prevReport.referenceId || ''),
        reportDate: medicalReport.reportDate !== undefined ? (medicalReport.reportDate ? new Date(medicalReport.reportDate) : null) : prevReport.reportDate,
        notes: medicalReport.notes !== undefined ? String(medicalReport.notes).trim() : (prevReport.notes || ''),
        attachmentName: medicalReport.attachmentName !== undefined ? String(medicalReport.attachmentName).trim() : (prevReport.attachmentName || ''),
        attachmentDataUrl: medicalReport.attachmentDataUrl !== undefined ? String(medicalReport.attachmentDataUrl) : (prevReport.attachmentDataUrl || ''),
        submittedAt: new Date(),
      };
      if (
        nextReport.labName !== (prevReport.labName || '') ||
        nextReport.referenceId !== (prevReport.referenceId || '') ||
        nextReport.notes !== (prevReport.notes || '') ||
        nextReport.attachmentDataUrl !== (prevReport.attachmentDataUrl || '')
      ) {
        requiresReverification = true;
      }
      profile.medicalReport = nextReport;
    }

    if (requiresReverification) {
      profile.verificationStatus = 'pending';
      profile.verifiedByHospitalId = null;
      profile.verifiedByHospitalName = '';
      profile.verifiedAt = null;
      profile.verificationNotes = '';
    }

    if (availability !== undefined) profile.availability = Boolean(availability);
    if (locationPermission !== undefined) profile.locationPermission = Boolean(locationPermission);
    if (areaLabel !== undefined) profile.areaLabel = String(areaLabel).trim();
    if (Array.isArray(coordinates) && coordinates.length === 2) {
      profile.location = {
        type: 'Point',
        coordinates: coordinates.map(Number),
      };
      profile.locationUpdatedAt = new Date();
      profile.locationSource = req.body.source || 'gps_foreground';
      if (req.body.accuracyMeters !== undefined) {
        profile.locationAccuracyMeters = Number(req.body.accuracyMeters);
      }
    }

    await profile.save();
    const updatedUser = await User.findById(req.user._id).select('-passwordHash').lean();
    const eligibility = evaluateDonorEligibility(profile);

    if (requiresReverification) {
      emitToAllHospitals('donor:pending_verification', {
        donorId: String(profile._id),
        name: updatedUser?.name,
        bloodGroup: profile.bloodGroup,
        verificationStatus: profile.verificationStatus,
      });
    }

    return res.json({
      user: updatedUser,
      profile,
      eligibility,
      reverificationTriggered: requiresReverification,
    });
  } catch (err) {
    console.error('[Donors] PUT /me error:', err);
    return res.status(500).json({ error: 'Failed to update donor profile' });
  }
});

router.patch('/availability', async (req, res) => {
  try {
    const profile = await DonorProfile.findOne({ userId: req.user._id });
    if (!profile) {
      return res.status(404).json({ error: 'Donor profile not found' });
    }

    const { availability, locationPermission, coordinates, areaLabel, snoozedHours } = req.body;
    if (availability !== undefined) profile.availability = Boolean(availability);
    if (locationPermission !== undefined) profile.locationPermission = Boolean(locationPermission);
    if (areaLabel !== undefined) profile.areaLabel = String(areaLabel).trim();
    if (snoozedHours !== undefined) {
      const hours = Number(snoozedHours);
      profile.snoozedUntil =
        Number.isFinite(hours) && hours > 0
          ? new Date(Date.now() + hours * 60 * 60 * 1000)
          : null;
    }
    if (Array.isArray(coordinates) && coordinates.length === 2) {
      profile.location = {
        type: 'Point',
        coordinates: coordinates.map(Number),
      };
      profile.locationUpdatedAt = new Date();
      profile.locationSource = req.body.source || 'gps_foreground';
      if (req.body.accuracyMeters !== undefined) {
        profile.locationAccuracyMeters = Number(req.body.accuracyMeters);
      }
    }

    await profile.save();
    const eligibility = evaluateDonorEligibility(profile);

    return res.json({
      profile,
      eligibility,
    });
  } catch (err) {
    console.error('[Donors] PATCH /availability error:', err);
    return res.status(500).json({ error: 'Failed to update availability' });
  }
});

/**
 * Donor Emergency Request Inbox (Section 5.1):
 * Lists requests where this donor has been notified or has responded.
 */
router.get('/requests', async (req, res) => {
  try {
    const profile = await DonorProfile.findOne({ userId: req.user._id }).lean();
    if (!profile) {
      return res.status(404).json({ error: 'Donor profile not found' });
    }

    const matches = await DonorMatch.find({
      donorId: profile._id,
      notified: true,
    })
      .sort({ notifiedAt: -1 })
      .lean();

    const requestIds = matches.map((m) => m.requestId);
    const requests = await BloodRequest.find({ _id: { $in: requestIds } }).lean();
    const hospitalIds = requests.map((r) => r.hospitalId);
    const hospitals = await Hospital.find({ _id: { $in: hospitalIds } }).lean();

    const requestMap = new Map(requests.map((r) => [String(r._id), r]));
    const hospitalMap = new Map(hospitals.map((h) => [String(h._id), h]));

    const inbox = matches
      .map((match) => {
        const request = requestMap.get(String(match.requestId));
        if (!request) return null;
        const hospital = hospitalMap.get(String(request.hospitalId));
        const accepted = match.responseStatus === 'accepted';
        const hasMission = accepted || match.responseStatus === 'withdrawn';
        const activePinStages = ['accepted', 'en_route', 'arrived'];
        const showPin = accepted && activePinStages.includes(match.fulfillmentStage || 'accepted');
        return {
          matchId: match._id,
          requestId: request._id,
          bloodGroup: request.bloodGroup,
          units: request.units,
          acceptedUnits: request.acceptedUnits,
          urgency: request.urgency,
          notes: request.notes,
          requestStatus: request.status,
          createdAt: request.createdAt,
          hospitalName: hospital?.hospitalName || 'Hospital',
          hospitalAddress: hospital?.address || '',
          hospitalCoordinates: accepted ? hospital?.location?.coordinates || null : null,
          distanceKm: match.distanceKm,
          etaMinutes: match.etaMinutes,
          etaSource: match.etaSource,
          compatibilityType: match.compatibilityType,
          tier: match.tier,
          responseStatus: match.responseStatus,
          fulfillmentStage: hasMission ? match.fulfillmentStage || 'accepted' : 'none',
          arrivalPin: showPin ? match.arrivalPin || null : null,
          messages: hasMission ? match.messages || [] : [],
          deferralReason: hasMission ? match.deferralReason || '' : '',
          notifiedAt: match.notifiedAt,
          respondedAt: match.respondedAt,
        };
      })
      .filter(Boolean);

    return res.json({
      inbox,
      donationHistory: profile.donationHistory || [],
    });
  } catch (err) {
    console.error('[Donors] GET /requests error:', err);
    return res.status(500).json({ error: 'Failed to load donor request inbox' });
  }
});

/**
 * Fetch donor's old/historical donation records with summary metrics & eligibility countdown.
 */
router.get('/history', async (req, res) => {
  try {
    const profile = await DonorProfile.findOne({ userId: req.user._id }).lean();
    if (!profile) {
      return res.status(404).json({ error: 'Donor profile not found' });
    }

    const statusFilter = String(req.query.status || 'all').toLowerCase();
    const allRecords = [...(profile.donationHistory || [])].sort(
      (a, b) => new Date(b.donatedAt).getTime() - new Date(a.donatedAt).getTime()
    );

    const records =
      statusFilter === 'all'
        ? allRecords
        : allRecords.filter((r) => r.status === statusFilter);

    const eligibility = evaluateDonorEligibility(profile);
    const completed = allRecords.filter((r) => r.status === 'completed');
    const totalUnitsDonated = completed.reduce((sum, r) => sum + Number(r.units || 1), 0);

    let nextEligibleDate = null;
    if (profile.lastDonationDate) {
      const last = new Date(profile.lastDonationDate);
      if (!Number.isNaN(last.getTime())) {
        nextEligibleDate = new Date(
          last.getTime() + eligibility.minGapDays * 24 * 60 * 60 * 1000
        );
      }
    }

    return res.json({
      records,
      summary: {
        totalRecords: allRecords.length,
        totalCompleted: completed.length,
        totalUnitsDonated,
        totalScheduled: allRecords.filter((r) => r.status === 'scheduled').length,
        totalDeferred: allRecords.filter((r) => r.status === 'deferred').length,
        totalWithdrawn: allRecords.filter((r) => r.status === 'withdrawn').length,
        lastDonationDate: profile.lastDonationDate || null,
        daysSinceLastDonation: eligibility.daysSinceLastDonation,
        minGapDays: eligibility.minGapDays,
        nextEligibleDate,
      },
      eligibility,
    });
  } catch (err) {
    console.error('[Donors] GET /history error:', err);
    return res.status(500).json({ error: 'Failed to fetch donation history' });
  }
});

/**
 * Log an old external blood donation record (e.g., from another blood bank)
 * so the donor's historical records and 90/120-day cooldown remain accurate.
 */
router.post('/history', async (req, res) => {
  try {
    const profile = await DonorProfile.findOne({ userId: req.user._id });
    if (!profile) {
      return res.status(404).json({ error: 'Donor profile not found' });
    }

    const { hospitalName, bloodGroup, units = 1, donatedAt } = req.body;
    if (!hospitalName || !donatedAt) {
      return res.status(400).json({ error: 'hospitalName and donatedAt are required' });
    }

    const parsedDate = new Date(donatedAt);
    if (Number.isNaN(parsedDate.getTime()) || parsedDate.getTime() > Date.now()) {
      return res.status(400).json({ error: 'donatedAt must be a valid past date' });
    }

    const group = bloodGroup || profile.bloodGroup;
    if (!BLOOD_GROUPS.includes(group)) {
      return res.status(400).json({ error: 'Invalid bloodGroup' });
    }

    profile.donationHistory.unshift({
      requestId: null,
      hospitalName: String(hospitalName).trim(),
      bloodGroup: group,
      units: Math.max(1, Number(units) || 1),
      donatedAt: parsedDate,
      status: 'completed',
    });

    if (
      !profile.lastDonationDate ||
      parsedDate.getTime() > new Date(profile.lastDonationDate).getTime()
    ) {
      profile.lastDonationDate = parsedDate;
    }

    await profile.save();
    const eligibility = evaluateDonorEligibility(profile);

    return res.status(201).json({
      record: profile.donationHistory[0],
      donationHistory: profile.donationHistory,
      eligibility,
    });
  } catch (err) {
    console.error('[Donors] POST /history error:', err);
    return res.status(500).json({ error: 'Failed to add donation record' });
  }
});

export default router;
