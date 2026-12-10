import crypto from 'node:crypto';
import bcrypt from 'bcryptjs';
import { Router } from 'express';
import { authenticate, signAuthToken } from '../middleware/auth.js';
import { BLOOD_GROUPS, DonorProfile } from '../models/DonorProfile.js';
import { Hospital } from '../models/Hospital.js';
import { User } from '../models/User.js';
import { evaluateDonorEligibility } from '../services/eligibilityEngine.js';
import { emitToAllHospitals, sendPasswordResetEmail } from '../services/notificationService.js';

const router = Router();

router.post('/register', async (req, res) => {
  try {
    const { name, email, phone, password, role } = req.body;

    if (!name || !email || !phone || !password || !role) {
      return res.status(400).json({ error: 'name, email, phone, password, and role are required' });
    }

    if (!['donor', 'hospital'].includes(role)) {
      return res.status(400).json({ error: 'role must be donor or hospital' });
    }

    if (String(password).length < 6) {
      return res.status(400).json({ error: 'Password must be at least 6 characters' });
    }

    const normalizedEmail = String(email).toLowerCase().trim();
    const existing = await User.findOne({ email: normalizedEmail });
    if (existing) {
      return res.status(409).json({ error: 'An account with this email already exists' });
    }

    const passwordHash = await bcrypt.hash(password, 10);
    const user = await User.create({
      name: String(name).trim(),
      email: normalizedEmail,
      phone: String(phone).trim(),
      passwordHash,
      role,
    });

    let profile = null;

    try {
      if (role === 'donor') {
        const {
          bloodGroup = 'O+',
          gender = 'male',
          age = 24,
          weight = 65,
          hemoglobin = 14.0,
          lastDonationDate = null,
          conditions = {},
          availability = true,
          locationPermission = true,
          areaLabel = 'Akurdi, Pune',
          coordinates = [73.7606, 18.6448],
          medicalReport = {},
        } = req.body;

        if (!BLOOD_GROUPS.includes(bloodGroup)) {
          await User.deleteOne({ _id: user._id });
          return res.status(400).json({ error: 'Invalid bloodGroup value' });
        }

        profile = await DonorProfile.create({
          userId: user._id,
          bloodGroup,
          gender,
          age: Number(age),
          weight: Number(weight),
          hemoglobin: Number(hemoglobin),
          lastDonationDate: lastDonationDate ? new Date(lastDonationDate) : null,
          conditions,
          availability: Boolean(availability),
          locationPermission: Boolean(locationPermission),
          areaLabel,
          location: {
            type: 'Point',
            coordinates: Array.isArray(coordinates) && coordinates.length === 2
              ? coordinates.map(Number)
              : [73.7606, 18.6448],
          },
          verificationStatus: 'pending',
          medicalReport: {
            labName: String(medicalReport.labName || '').trim(),
            referenceId: String(medicalReport.referenceId || '').trim(),
            reportDate: medicalReport.reportDate ? new Date(medicalReport.reportDate) : null,
            notes: String(medicalReport.notes || '').trim(),
            attachmentName: String(medicalReport.attachmentName || '').trim(),
            attachmentDataUrl: String(medicalReport.attachmentDataUrl || ''),
            submittedAt: new Date(),
          },
        });

        emitToAllHospitals('donor:pending_verification', {
          donorId: String(profile._id),
          name: user.name,
          bloodGroup: profile.bloodGroup,
          verificationStatus: profile.verificationStatus,
        });
      } else {
        const {
          hospitalName,
          address = 'Akurdi, Pune',
          coordinates = [73.7582, 18.6458],
        } = req.body;

        if (!hospitalName) {
          await User.deleteOne({ _id: user._id });
          return res.status(400).json({ error: 'hospitalName is required for hospital registration' });
        }

        profile = await Hospital.create({
          userId: user._id,
          hospitalName: String(hospitalName).trim(),
          address: String(address).trim(),
          location: {
            type: 'Point',
            coordinates: Array.isArray(coordinates) && coordinates.length === 2
              ? coordinates.map(Number)
              : [73.7582, 18.6458],
          },
          verificationStatus: 'verified',
        });
      }
    } catch (profileErr) {
      await User.deleteOne({ _id: user._id });
      return res.status(400).json({ error: profileErr.message || 'Invalid profile fields' });
    }

    const token = signAuthToken(user);
    const safeUser = {
      _id: user._id,
      name: user.name,
      email: user.email,
      phone: user.phone,
      role: user.role,
    };

    return res.status(201).json({
      token,
      user: safeUser,
      profile,
      eligibility: role === 'donor' ? evaluateDonorEligibility(profile) : undefined,
    });
  } catch (err) {
    console.error('[Auth] Register error:', err);
    return res.status(500).json({ error: 'Registration failed' });
  }
});

router.post('/login', async (req, res) => {
  try {
    const { email, password, expectedRole } = req.body;
    if (!email || !password) {
      return res.status(400).json({ error: 'email and password are required' });
    }

    const user = await User.findOne({ email: String(email).toLowerCase().trim() });
    if (!user) {
      return res.status(401).json({ error: 'Invalid email or password' });
    }

    const isMatch = await bcrypt.compare(password, user.passwordHash);
    if (!isMatch) {
      return res.status(401).json({ error: 'Invalid email or password' });
    }

    if (expectedRole && user.role !== expectedRole) {
      return res.status(403).json({
        error: `This portal is restricted to ${expectedRole} accounts`,
      });
    }

    const profile =
      user.role === 'donor'
        ? await DonorProfile.findOne({ userId: user._id }).lean()
        : await Hospital.findOne({ userId: user._id }).lean();

    const token = signAuthToken(user);
    return res.json({
      token,
      user: {
        _id: user._id,
        name: user.name,
        email: user.email,
        phone: user.phone,
        role: user.role,
      },
      profile,
      eligibility: user.role === 'donor' && profile ? evaluateDonorEligibility(profile) : undefined,
    });
  } catch (err) {
    console.error('[Auth] Login error:', err);
    return res.status(500).json({ error: 'Login failed' });
  }
});

router.get('/me', authenticate, async (req, res) => {
  try {
    const profile =
      req.user.role === 'donor'
        ? await DonorProfile.findOne({ userId: req.user._id }).lean()
        : await Hospital.findOne({ userId: req.user._id }).lean();

    return res.json({
      user: req.user,
      profile,
      eligibility: req.user.role === 'donor' && profile ? evaluateDonorEligibility(profile) : undefined,
    });
  } catch (err) {
    console.error('[Auth] /me error:', err);
    return res.status(500).json({ error: 'Failed to load profile' });
  }
});

/**
 * Step 1 of Password Reset: issues a 6-digit verification code valid for 15 minutes.
 */
router.post('/forgot-password', async (req, res) => {
  try {
    const { email, expectedRole } = req.body;
    if (!email) {
      return res.status(400).json({ error: 'email is required' });
    }

    const user = await User.findOne({ email: String(email).toLowerCase().trim() });
    if (!user) {
      return res.status(404).json({ error: 'No account found with that email address' });
    }

    if (expectedRole && user.role !== expectedRole) {
      return res.status(403).json({
        error: `This portal is restricted to ${expectedRole} accounts`,
      });
    }

    const code = String(crypto.randomInt(100000, 1000000));
    user.resetCodeHash = await bcrypt.hash(code, 8);
    user.resetCodeExpiresAt = new Date(Date.now() + 15 * 60 * 1000);
    await user.save();

    const delivery = await sendPasswordResetEmail({
      email: user.email,
      name: user.name,
      code,
    });

    return res.json({
      message: delivery.smtpConfigured
        ? 'Password reset code sent to your email address.'
        : 'Password reset code generated (SMTP not configured; sandbox code provided for demo).',
      channel: delivery.channel,
      ...(delivery.smtpConfigured ? {} : { demoResetCode: code }),
    });
  } catch (err) {
    console.error('[Auth] forgot-password error:', err);
    return res.status(500).json({ error: 'Failed to initiate password reset' });
  }
});

/**
 * Step 2 of Password Reset: verifies 6-digit code and updates passwordHash.
 */
router.post('/reset-password', async (req, res) => {
  try {
    const { email, code, newPassword } = req.body;
    if (!email || !code || !newPassword) {
      return res.status(400).json({ error: 'email, code, and newPassword are required' });
    }

    if (String(newPassword).length < 6) {
      return res.status(400).json({ error: 'New password must be at least 6 characters' });
    }

    const user = await User.findOne({ email: String(email).toLowerCase().trim() });
    if (!user || !user.resetCodeHash || !user.resetCodeExpiresAt) {
      return res.status(400).json({ error: 'No active password reset request for this email' });
    }

    if (user.resetCodeExpiresAt.getTime() < Date.now()) {
      return res.status(400).json({ error: 'Reset code has expired. Request a new code.' });
    }

    const isCodeValid = await bcrypt.compare(String(code).trim(), user.resetCodeHash);
    if (!isCodeValid) {
      return res.status(400).json({ error: 'Invalid verification code' });
    }

    user.passwordHash = await bcrypt.hash(String(newPassword), 10);
    user.resetCodeHash = '';
    user.resetCodeExpiresAt = null;
    await user.save();

    return res.json({
      message: 'Password has been reset successfully. You can now sign in with your new password.',
    });
  } catch (err) {
    console.error('[Auth] reset-password error:', err);
    return res.status(500).json({ error: 'Failed to reset password' });
  }
});

/**
 * Authenticated password change from Profile screen.
 */
router.post('/change-password', authenticate, async (req, res) => {
  try {
    const { currentPassword, newPassword } = req.body;
    if (!currentPassword || !newPassword) {
      return res.status(400).json({ error: 'currentPassword and newPassword are required' });
    }

    if (String(newPassword).length < 6) {
      return res.status(400).json({ error: 'New password must be at least 6 characters' });
    }

    const user = await User.findById(req.user._id);
    if (!user) {
      return res.status(404).json({ error: 'User not found' });
    }

    const isMatch = await bcrypt.compare(String(currentPassword), user.passwordHash);
    if (!isMatch) {
      return res.status(401).json({ error: 'Current password is incorrect' });
    }

    user.passwordHash = await bcrypt.hash(String(newPassword), 10);
    await user.save();

    return res.json({ message: 'Password updated successfully.' });
  } catch (err) {
    console.error('[Auth] change-password error:', err);
    return res.status(500).json({ error: 'Failed to update password' });
  }
});

export default router;
