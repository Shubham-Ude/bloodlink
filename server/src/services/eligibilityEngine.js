export const MEDICAL_DISCLAIMER =
  'Preliminary software screening only, not medical clearance. Final donation clearance must be determined by qualified medical professionals.';

export const ELIGIBILITY_THRESHOLDS = {
  minAge: 18,
  maxAge: 65,
  minWeightKg: 45,
  minHemoglobinGdL: 12.5,
  minGapDaysMale: 90,
  minGapDaysFemale: 120,
};

/**
 * Deterministic Eligibility Rule Engine (Section 3.4 + Hospital Report Verification).
 * Evaluates hospital verification status, age, weight, hemoglobin, donation interval,
 * disqualifying medical conditions, and operational availability/location readiness.
 */
export function evaluateDonorEligibility(
  donorProfile,
  referenceDate = new Date(),
  { skipHospitalVerification = false } = {}
) {
  const reasons = [];
  const checks = {
    hospitalVerification: true,
    age: true,
    weight: true,
    hemoglobin: true,
    donationGap: true,
    medicalConditions: true,
    availability: true,
    locationPermission: true,
    snooze: true,
  };

  if (!skipHospitalVerification) {
    const vStatus = donorProfile.verificationStatus || 'pending';
    if (vStatus === 'pending') {
      checks.hospitalVerification = false;
      reasons.push('Pending hospital verification of donor medical report');
    } else if (vStatus === 'rejected') {
      checks.hospitalVerification = false;
      const note = donorProfile.verificationNotes?.trim();
      reasons.push(
        note
          ? `Donor medical report rejected by hospital (${note})`
          : 'Donor medical report rejected by hospital'
      );
    }
  }

  const age = Number(donorProfile.age);
  if (!Number.isFinite(age) || age < ELIGIBILITY_THRESHOLDS.minAge || age > ELIGIBILITY_THRESHOLDS.maxAge) {
    checks.age = false;
    reasons.push(
      `Age ${Number.isFinite(age) ? age : 'N/A'} outside allowed range (${ELIGIBILITY_THRESHOLDS.minAge}–${ELIGIBILITY_THRESHOLDS.maxAge} years)`
    );
  }

  const weight = Number(donorProfile.weight);
  if (!Number.isFinite(weight) || weight < ELIGIBILITY_THRESHOLDS.minWeightKg) {
    checks.weight = false;
    reasons.push(
      `Weight ${Number.isFinite(weight) ? weight : 'N/A'} kg below minimum ${ELIGIBILITY_THRESHOLDS.minWeightKg} kg`
    );
  }

  const hemoglobin = Number(donorProfile.hemoglobin);
  if (!Number.isFinite(hemoglobin) || hemoglobin < ELIGIBILITY_THRESHOLDS.minHemoglobinGdL) {
    checks.hemoglobin = false;
    reasons.push(
      `Hemoglobin ${Number.isFinite(hemoglobin) ? hemoglobin : 'N/A'} g/dL below minimum ${ELIGIBILITY_THRESHOLDS.minHemoglobinGdL} g/dL`
    );
  }

  const minGapDays =
    donorProfile.gender === 'male'
      ? ELIGIBILITY_THRESHOLDS.minGapDaysMale
      : ELIGIBILITY_THRESHOLDS.minGapDaysFemale;

  let daysSinceLastDonation = null;
  if (donorProfile.lastDonationDate) {
    const lastDate = new Date(donorProfile.lastDonationDate);
    if (!Number.isNaN(lastDate.getTime())) {
      const diffMs = referenceDate.getTime() - lastDate.getTime();
      daysSinceLastDonation = Math.floor(diffMs / (1000 * 60 * 60 * 24));
      if (daysSinceLastDonation < minGapDays) {
        checks.donationGap = false;
        reasons.push(
          `Last donation ${daysSinceLastDonation} days ago (minimum ${minGapDays} days required for ${
            donorProfile.gender === 'male' ? 'male' : 'female/other'
          } donors)`
        );
      }
    }
  }

  const cond = donorProfile.conditions || {};
  const activeConditions = [];
  if (cond.recentInfection) activeConditions.push('recent infection');
  if (cond.chronicIllness) activeConditions.push('chronic illness');
  if (cond.recentSurgeryOrTattoo) activeConditions.push('recent surgery/tattoo');
  if (cond.onMedication) activeConditions.push('disqualifying medication');
  if (cond.pregnantOrNursing) activeConditions.push('pregnant or nursing');
  if (typeof cond.otherDisqualifying === 'string' && cond.otherDisqualifying.trim().length > 0) {
    activeConditions.push(cond.otherDisqualifying.trim());
  }

  if (activeConditions.length > 0) {
    checks.medicalConditions = false;
    reasons.push(`Disqualifying medical condition(s): ${activeConditions.join(', ')}`);
  }

  if (donorProfile.availability === false) {
    checks.availability = false;
    reasons.push('Donor is currently marked unavailable');
  }

  if (donorProfile.locationPermission === false) {
    checks.locationPermission = false;
    reasons.push('Location permission is disabled by donor');
  }

  if (donorProfile.snoozedUntil) {
    const snoozeDate = new Date(donorProfile.snoozedUntil);
    if (!Number.isNaN(snoozeDate.getTime()) && snoozeDate.getTime() > referenceDate.getTime()) {
      checks.snooze = false;
      reasons.push(`Donor snoozed alerts until ${snoozeDate.toISOString().slice(0, 16).replace('T', ' ')}`);
    }
  }

  return {
    eligible: reasons.length === 0,
    reasons,
    checks,
    verificationStatus: donorProfile.verificationStatus || 'pending',
    daysSinceLastDonation,
    minGapDays,
    disclaimer: MEDICAL_DISCLAIMER,
  };
}
