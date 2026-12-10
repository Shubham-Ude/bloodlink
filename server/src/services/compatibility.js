/**
 * Red Blood Cell (RBC) compatibility map:
 * recipientBloodGroup -> list of compatible donor blood groups.
 */
export const COMPATIBILITY_MAP = {
  'O-': ['O-'],
  'O+': ['O+', 'O-'],
  'A-': ['A-', 'O-'],
  'A+': ['A+', 'A-', 'O+', 'O-'],
  'B-': ['B-', 'O-'],
  'B+': ['B+', 'B-', 'O+', 'O-'],
  'AB-': ['AB-', 'A-', 'B-', 'O-'],
  'AB+': ['AB+', 'AB-', 'A+', 'A-', 'B+', 'B-', 'O+', 'O-'],
};

export function evaluateCompatibility(recipientBloodGroup, donorBloodGroup) {
  if (!recipientBloodGroup || !donorBloodGroup) {
    return { isCompatible: false, compatibilityType: 'incompatible' };
  }
  if (recipientBloodGroup === donorBloodGroup) {
    return { isCompatible: true, compatibilityType: 'exact' };
  }
  const allowed = COMPATIBILITY_MAP[recipientBloodGroup] || [];
  if (allowed.includes(donorBloodGroup)) {
    return { isCompatible: true, compatibilityType: 'compatible' };
  }
  return { isCompatible: false, compatibilityType: 'incompatible' };
}
