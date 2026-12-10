# BloodLink – An Intelligent Blood Donation & Emergency Response Network

**Academic Context:** B.E. Computer Engineering (Academic Year 2026–2027)  
**Institution:** Dr. D. Y. Patil Institute of Engineering, Management & Research, Akurdi, Pune  

BloodLink coordinates emergency blood donation through two role-separated client applications sharing one backend and MongoDB database:
- **Hospital Web Dashboard (`hospital-web/`)** — React + Vite + Tailwind CSS + Socket.io-client
- **Android Donor Application (`mobile/`)** — React Native + Expo + `expo-location` + Socket.io-client
- **Shared Backend (`server/`)** — Node.js + Express + MongoDB/Mongoose (`2dsphere` geospatial index) + Socket.io + JWT + bcrypt + modular Routing/Twilio/Nodemailer integrations

---

## Repository Structure

```text
BloodLink/
├── server/         # Express API, Mongoose models, eligibility & matching engines, staged escalation, Socket.io
├── hospital-web/   # React + Vite + Tailwind CSS hospital operations dashboard
├── mobile/         # React Native / Expo Android donor application
└── README.md
```

---

## Key Implemented Capabilities

1. **Authentication & Role Separation (`POST /api/auth/register`, `POST /api/auth/login`, `GET /api/auth/me`)**
   - Passwords hashed with `bcryptjs`; JWT authentication for REST and Socket.io.
   - Strict role guards (`donor` vs `hospital`) prevent donors from accessing hospital-only dispatch/matching routes and vice versa.
2. **Deterministic Preliminary Eligibility Rule Engine (`server/src/services/eligibilityEngine.js`)**
   - Hospital verification gate: newly registered donors default to `pending` and remain ineligible until a hospital verifies their submitted medical/lab report (`PATCH /api/hospitals/donors/:donorId/verify`).
   - Age: `18–65` years
   - Weight: `>= 45 kg`
   - Hemoglobin: `>= 12.5 g/dL`
   - Donation interval: minimum `90 days` for male donors, `120 days` for female/other donors
   - Disqualifying medical condition checks + availability and location permission checks
   - Retains exclusion reasons for filtered-out compatible donors so hospital staff can audit why candidates were excluded.
   - Displays clinical disclaimer: *"Preliminary software screening only, not medical clearance. Final donation clearance must be determined by qualified medical professionals."*
3. **Blood-Group Compatibility, Weighted Ranking & ETA Refinement (`server/src/services/matchingEngine.js`)**
   - ABO/Rh red blood cell compatibility filtering (`exact` vs `compatible`).
   - Composite score (0–100) weighted across: compatibility (`35%`), Haversine proximity (`35%`), donation recency (`15%`), and Bayesian-smoothed historical response reliability (`15%`).
   - Optional external routing ETA refinement (`ROUTING_API_URL`) for top candidates with automatic Haversine fallback.
4. **Staged Radius-Tier Escalation (`server/src/services/escalationScheduler.js`)**
   - Default tiers: `5 km` (Tier 1) → `15 km` (Tier 2) → `35 km` (Tier 3) configured via `ESCALATION_TIER_RADII_KM` and `ESCALATION_TIER_TIMEOUT_MS`.
   - Automatically stops escalation once required units are accepted (`stopped_fulfilled`), cancelled (`stopped_cancelled`), or tiers are exhausted (`stopped_exhausted`).
5. **Privacy Enforcement (`server/src/services/privacy.js`)**
   - Donor name, phone, email, and exact GPS coordinates are redacted from hospital responses and Socket.io payloads until the donor explicitly accepts the request.
6. **Real-Time Synchronization & Optional Fallback Channels**
   - Socket.io rooms (`user:<userId>`, `hospital:<hospitalId>`) deliver instant alerts and live accept/decline/escalation updates.
   - Optional Twilio SMS (`TWILIO_*`) and Nodemailer SMTP (`SMTP_*`) adapters fall back cleanly to sandbox logging when unconfigured.

---

## Running Locally

### Prerequisites
- Node.js 20+
- MongoDB running locally on `mongodb://127.0.0.1:27017/bloodlink`

### 1. Start the Shared Backend (`server/`)
```powershell
cd BloodLink\server
npm install
npm run seed      # Seeds 1 fictional hospital & 10 fictional donor profiles in Akurdi/Pune
npm run dev       # Starts API + Socket.io server on http://localhost:5000
```

Run backend tests:
```powershell
cd BloodLink\server
npm test
```

### 2. Start the Hospital Web Dashboard (`hospital-web/`)
```powershell
cd BloodLink\hospital-web
npm install
npm run dev       # Opens Vite dashboard at http://localhost:5173
```

### 3. Start the Android Donor Application (`mobile/`)
```powershell
cd BloodLink\mobile
npm install
npx expo start --android   # Or scan QR in Expo Go (set API URL on login screen to your PC LAN IP)
```

---

## Sample Demonstration Flow (Fictional Data Only)

All seeded accounts use password **`Demo@1234`**:
- **Hospital Staff:** `hospital@bloodlink.demo` (*Sahyadri Emergency Medical Center (Sample)*, Akurdi, Pune)
- **Sample Donors:**
  - `priya.donor@bloodlink.demo` (`A+`, Tier 1, Eligible)
  - `aarav.donor@bloodlink.demo` (`O-`, Tier 1, Eligible)
  - `rohan.donor@bloodlink.demo` (`O+`, Tier 1, Eligible)
  - `meera.donor@bloodlink.demo` (`O+`, Tier 1, **Ineligible**: Hb 11.4 g/dL < 12.5)
  - `siddharth.donor@bloodlink.demo` (`A+`, Tier 1, **Ineligible**: donated 35 days ago < 90 days)
  - `tanvi.pending@bloodlink.demo` (`A+`, Tier 1, **Pending Hospital Verification**: awaiting lab report approval)

**Demo Walkthrough:**
1. Sign in to `hospital-web` with `hospital@bloodlink.demo` (or click **Fill Sample Account**).
2. Click **New Emergency Request** and submit a request (e.g., `A+`, `1` unit, `critical`).
3. Observe screening metrics, filtered-out donors with retained eligibility reasons, ranked candidates, and locked donor contact/GPS info.
4. Sign in on the Expo Android donor app (`mobile/`) as `priya.donor@bloodlink.demo` (or `aarav.donor@bloodlink.demo`).
5. Open the **Alerts** tab, tap **Accept Request**, and confirm — watch the Hospital Web Dashboard update live via Socket.io and unlock Priya's contact details & exact location.
