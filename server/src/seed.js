import bcrypt from 'bcryptjs';
import mongoose from 'mongoose';
import { config } from './config/env.js';
import { BloodRequest } from './models/BloodRequest.js';
import { DonorMatch } from './models/DonorMatch.js';
import { DonorProfile } from './models/DonorProfile.js';
import { Hospital } from './models/Hospital.js';
import { User } from './models/User.js';

const daysAgo = (days) => new Date(Date.now() - days * 24 * 60 * 60 * 1000);

export async function seedDatabase({ closeConnection = true } = {}) {
  if (mongoose.connection.readyState === 0) {
    await mongoose.connect(config.mongodbUri);
  }

  await Promise.all([
    DonorMatch.deleteMany({}),
    BloodRequest.deleteMany({}),
    DonorProfile.deleteMany({}),
    Hospital.deleteMany({}),
    User.deleteMany({}),
  ]);

  const passwordHash = await bcrypt.hash('Demo@1234', 10);

  const hospitalUser = await User.create({
    name: 'Dr. Kavita Deshpande (Duty Coordinator)',
    email: 'hospital@bloodlink.demo',
    phone: '+91-9822001100',
    passwordHash,
    role: 'hospital',
  });

  const hospital = await Hospital.create({
    userId: hospitalUser._id,
    hospitalName: 'Sahyadri Emergency Medical Center (Sample)',
    address: 'Sector 29, Near DYPIEMR, Akurdi, Pune 411044',
    location: {
      type: 'Point',
      coordinates: [73.7582, 18.6458], // [lng, lat]
    },
    verificationStatus: 'verified',
  });

  const partnerUser = await User.create({
    name: 'Dr. Mahesh Joshi (Blood Bank Officer)',
    email: 'lokmanya@bloodlink.demo',
    phone: '+91-9822001200',
    passwordHash,
    role: 'hospital',
  });

  await Hospital.create({
    userId: partnerUser._id,
    hospitalName: 'Lokmanya Partner Hospital (Sample)',
    address: 'Sector 24, Nigdi Pradhikaran, Pune 411044',
    location: {
      type: 'Point',
      coordinates: [73.7715, 18.6562], // ~1.8 km away for overflow relay demo
    },
    verificationStatus: 'verified',
  });

  const sampleDonors = [
    {
      name: 'Aarav Kulkarni',
      email: 'aarav.donor@bloodlink.demo',
      phone: '+91-9822001101',
      bloodGroup: 'O-',
      gender: 'male',
      age: 26,
      weight: 70,
      hemoglobin: 14.8,
      lastDonationDate: daysAgo(150),
      availability: true,
      locationPermission: true,
      areaLabel: 'Akurdi Railway Station, Pune',
      coordinates: [73.7652, 18.6495],
      totalNotified: 4,
      totalAccepted: 4,
      totalDeclined: 0,
      donationHistory: [
        {
          hospitalName: 'Sahyadri Emergency Medical Center (Sample)',
          bloodGroup: 'O-',
          units: 1,
          donatedAt: daysAgo(150),
          status: 'completed',
        },
      ],
    },
    {
      name: 'Priya Deshmukh',
      email: 'priya.donor@bloodlink.demo',
      phone: '+91-9822001102',
      bloodGroup: 'A+',
      gender: 'female',
      age: 24,
      weight: 56,
      hemoglobin: 13.4,
      lastDonationDate: daysAgo(180),
      availability: true,
      locationPermission: true,
      areaLabel: 'Nigdi Pradhikaran, Pune',
      coordinates: [73.7695, 18.6612],
      totalNotified: 4,
      totalAccepted: 3,
      totalDeclined: 1,
      donationHistory: [
        {
          hospitalName: 'Lokmanya Hospital (Sample)',
          bloodGroup: 'A+',
          units: 1,
          donatedAt: daysAgo(180),
          status: 'completed',
        },
      ],
    },
    {
      name: 'Rohan Patil',
      email: 'rohan.donor@bloodlink.demo',
      phone: '+91-9822001103',
      bloodGroup: 'O+',
      gender: 'male',
      age: 29,
      weight: 74,
      hemoglobin: 15.1,
      lastDonationDate: daysAgo(120),
      availability: true,
      locationPermission: true,
      areaLabel: 'Chinchwad East, Pune',
      coordinates: [73.781, 18.6345],
      totalNotified: 3,
      totalAccepted: 2,
      totalDeclined: 1,
      donationHistory: [],
    },
    {
      name: 'Sneha Joshi',
      email: 'sneha.donor@bloodlink.demo',
      phone: '+91-9822001104',
      bloodGroup: 'B+',
      gender: 'female',
      age: 27,
      weight: 58,
      hemoglobin: 13.8,
      lastDonationDate: daysAgo(200),
      availability: true,
      locationPermission: true,
      areaLabel: 'Ravet, Pune',
      coordinates: [73.732, 18.6515],
      totalNotified: 2,
      totalAccepted: 2,
      totalDeclined: 0,
      donationHistory: [],
    },
    {
      name: 'Vikram Shinde',
      email: 'vikram.donor@bloodlink.demo',
      phone: '+91-9822001105',
      bloodGroup: 'A+',
      gender: 'male',
      age: 32,
      weight: 78,
      hemoglobin: 14.5,
      lastDonationDate: daysAgo(210),
      availability: true,
      locationPermission: true,
      areaLabel: 'Wakad, Pune',
      coordinates: [73.762, 18.598],
      totalNotified: 5,
      totalAccepted: 5,
      totalDeclined: 0,
      donationHistory: [],
    },
    {
      name: 'Ananya Nair',
      email: 'ananya.donor@bloodlink.demo',
      phone: '+91-9822001106',
      bloodGroup: 'O-',
      gender: 'female',
      age: 25,
      weight: 54,
      hemoglobin: 13.2,
      lastDonationDate: null,
      availability: true,
      locationPermission: true,
      areaLabel: 'Pimple Saudagar, Pune',
      coordinates: [73.799, 18.597],
      totalNotified: 1,
      totalAccepted: 1,
      totalDeclined: 0,
      donationHistory: [],
    },
    {
      name: 'Kabir Mehta',
      email: 'kabir.donor@bloodlink.demo',
      phone: '+91-9822001107',
      bloodGroup: 'AB+',
      gender: 'male',
      age: 35,
      weight: 80,
      hemoglobin: 15.0,
      lastDonationDate: daysAgo(130),
      availability: true,
      locationPermission: true,
      areaLabel: 'Shivajinagar, Pune',
      coordinates: [73.8475, 18.5308],
      totalNotified: 2,
      totalAccepted: 1,
      totalDeclined: 1,
      donationHistory: [],
    },
    {
      name: 'Meera Pawar',
      email: 'meera.donor@bloodlink.demo',
      phone: '+91-9822001108',
      bloodGroup: 'O+',
      gender: 'female',
      age: 22,
      weight: 49,
      hemoglobin: 11.4, // Below 12.5 g/dL threshold (ineligible demo case)
      lastDonationDate: daysAgo(190),
      availability: true,
      locationPermission: true,
      areaLabel: 'Akurdi Sector 26, Pune',
      coordinates: [73.755, 18.647],
      totalNotified: 0,
      totalAccepted: 0,
      totalDeclined: 0,
      donationHistory: [],
    },
    {
      name: 'Siddharth Rao',
      email: 'siddharth.donor@bloodlink.demo',
      phone: '+91-9822001109',
      bloodGroup: 'A+',
      gender: 'male',
      age: 28,
      weight: 68,
      hemoglobin: 14.2,
      lastDonationDate: daysAgo(35), // Within 90-day male gap (ineligible demo case)
      availability: true,
      locationPermission: true,
      areaLabel: 'Nigdi Yamunanagar, Pune',
      coordinates: [73.772, 18.658],
      totalNotified: 2,
      totalAccepted: 2,
      totalDeclined: 0,
      donationHistory: [
        {
          hospitalName: 'Sahyadri Emergency Medical Center (Sample)',
          bloodGroup: 'A+',
          units: 1,
          donatedAt: daysAgo(35),
          status: 'completed',
        },
      ],
    },
    {
      name: 'Neha Bhosale',
      email: 'neha.donor@bloodlink.demo',
      phone: '+91-9822001110',
      bloodGroup: 'B-',
      gender: 'female',
      age: 30,
      weight: 60,
      hemoglobin: 13.5,
      lastDonationDate: daysAgo(140),
      availability: false, // Marked unavailable
      locationPermission: true,
      areaLabel: 'Bhosari, Pune',
      coordinates: [73.841, 18.627],
      totalNotified: 1,
      totalAccepted: 1,
      totalDeclined: 0,
      donationHistory: [],
    },
    {
      name: 'Tanvi Kulkarni (Pending Report)',
      email: 'tanvi.pending@bloodlink.demo',
      phone: '+91-9822001111',
      bloodGroup: 'A+',
      gender: 'female',
      age: 23,
      weight: 55,
      hemoglobin: 13.9,
      lastDonationDate: null,
      availability: true,
      locationPermission: true,
      areaLabel: 'Akurdi Sector 28, Pune',
      coordinates: [73.7605, 18.6468],
      totalNotified: 0,
      totalAccepted: 0,
      totalDeclined: 0,
      verificationStatus: 'pending',
      medicalReport: {
        labName: 'Ruby Hall Diagnostics, Akurdi',
        referenceId: 'RHD-2026-88412',
        notes: 'CBC + Blood Grouping + Screening Panel attached by donor',
      },
      donationHistory: [],
    },
  ];

  for (const d of sampleDonors) {
    const user = await User.create({
      name: d.name,
      email: d.email,
      phone: d.phone,
      passwordHash,
      role: 'donor',
    });

    const vStatus = d.verificationStatus || 'verified';

    await DonorProfile.create({
      userId: user._id,
      bloodGroup: d.bloodGroup,
      gender: d.gender,
      age: d.age,
      weight: d.weight,
      hemoglobin: d.hemoglobin,
      lastDonationDate: d.lastDonationDate,
      conditions: {},
      availability: d.availability,
      locationPermission: d.locationPermission,
      areaLabel: d.areaLabel,
      location: {
        type: 'Point',
        coordinates: d.coordinates,
      },
      totalNotified: d.totalNotified,
      totalAccepted: d.totalAccepted,
      totalDeclined: d.totalDeclined,
      verificationStatus: vStatus,
      medicalReport: d.medicalReport || {
        labName: 'Sahyadri Pathology Lab (Sample)',
        referenceId: `SPL-2026-${String(user._id).slice(-5).toUpperCase()}`,
        reportDate: daysAgo(14),
        notes: 'Verified CBC, Hemoglobin & Blood Group screening report',
        submittedAt: daysAgo(14),
      },
      verifiedByHospitalId: vStatus === 'verified' ? hospital._id : null,
      verifiedByHospitalName: vStatus === 'verified' ? hospital.hospitalName : '',
      verifiedAt: vStatus === 'verified' ? daysAgo(13) : null,
      verificationNotes: vStatus === 'verified' ? 'Report verified during sample onboarding' : '',
      donationHistory: d.donationHistory,
    });
  }

  console.log('[Seed] Seeded 1 sample hospital and 11 sample donor profiles (10 verified, 1 pending verification).');
  if (closeConnection) {
    await mongoose.disconnect();
  }
  return { hospital };
}

// Run directly when invoked via `node src/seed.js`
if (process.argv[1]?.endsWith('seed.js')) {
  seedDatabase({ closeConnection: true }).catch((err) => {
    console.error('[Seed] Failed:', err);
    process.exit(1);
  });
}
