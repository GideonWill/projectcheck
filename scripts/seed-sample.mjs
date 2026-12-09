import { cert, getApps, initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { getFirestore } from 'firebase-admin/firestore';

const projectId = process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID;
const clientEmail = process.env.FIREBASE_ADMIN_CLIENT_EMAIL;
const privateKey = process.env.FIREBASE_ADMIN_PRIVATE_KEY?.replace(/\\n/g, '\n');

if (!projectId || !clientEmail || !privateKey) {
  throw new Error(
    'Set NEXT_PUBLIC_FIREBASE_PROJECT_ID, FIREBASE_ADMIN_CLIENT_EMAIL, and FIREBASE_ADMIN_PRIVATE_KEY in .env.local.'
  );
}

const app = getApps()[0] ?? initializeApp({
  credential: cert({ projectId, clientEmail, privateKey }),
  projectId,
});
const auth = getAuth(app);
const db = getFirestore(app);

const SAMPLE_USERS = [
  {
    email: 'admin@curtaincheck.local',
    password: 'Password123!',
    name: 'Admin User',
    role: 'admin',
  },
  {
    email: 'measurement@curtaincheck.local',
    password: 'Password123!',
    name: 'Habib',
    role: 'measurement',
  },
  {
    email: 'estimator@curtaincheck.local',
    password: 'Password123!',
    name: 'Ama Estimator',
    role: 'estimator',
  },
  {
    email: 'installer@curtaincheck.local',
    password: 'Password123!',
    name: 'Kwame Installer',
    role: 'installer',
  },
];

async function getOrCreateUser({ email, password, name }) {
  try {
    return await auth.getUserByEmail(email);
  } catch (error) {
    if (
      typeof error !== 'object' ||
      error === null ||
      !('code' in error) ||
      error.code !== 'auth/user-not-found'
    ) {
      throw error;
    }
    return auth.createUser({ email, password, displayName: name });
  }
}

async function main() {
  let measurementUserId = '';
  for (const sampleUser of SAMPLE_USERS) {
    const user = await getOrCreateUser(sampleUser);
    await db.collection('profiles').doc(user.uid).set({
      id: user.uid,
      name: sampleUser.name,
      role: sampleUser.role,
    });
    if (sampleUser.role === 'measurement') measurementUserId = user.uid;
    console.log(`Seeded ${sampleUser.email} (${sampleUser.role})`);
  }

  const codeKey = 'CUR-001';
  const jobRef = db.collection('jobs').doc('sample-cur-001');
  const codeRef = db.collection('job_codes').doc(encodeURIComponent(codeKey));
  const existing = await jobRef.get();
  if (existing.exists) {
    console.log('Sample job CUR-001 already exists.');
    return;
  }

  const now = new Date().toISOString();
  await db.runTransaction(async (transaction) => {
    const reservedCode = await transaction.get(codeRef);
    if (reservedCode.exists) {
      console.log('Job code CUR-001 is already in use; skipping sample job.');
      return;
    }

    transaction.create(codeRef, { job_id: jobRef.id });
    transaction.create(jobRef, {
      code: codeKey,
      code_key: codeKey,
      stage: 'measured',
      client_name: 'Dr Frank Adjiringanor Demargo',
      phone: null,
      address: null,
      install_at: null,
      measured_by: 'Habib',
      notes:
        'The client already has automated motors and reels. Schedule one visit to install reels, tracks and blinds, then a later visit to fix the curtains.',
      sewing_machine: true,
      extras: ['Scaffold to site'],
      quote_ref: null,
      created_by: measurementUserId,
      created_at: now,
      updated_at: now,
      windows: [
        {
          id: 'sample-cur-001-window-1',
          job_id: jobRef.id,
          position: 1,
          width_text: '370cm',
          length_text: '735cm (automation)',
          location: 'Hall',
          type: 'curtain',
          curtain_yards: 42.5,
          voile_yards: 42.5,
          fabric_code: '2100-5',
          remarks: '(automation)',
        },
        {
          id: 'sample-cur-001-window-2',
          job_id: jobRef.id,
          position: 2,
          width_text: '210cm',
          length_text: '735cm (automation)',
          location: 'Hall',
          type: 'curtain',
          curtain_yards: 25.5,
          voile_yards: 25.5,
          fabric_code: '2100-5',
          remarks: '(automation)',
        },
        {
          id: 'sample-cur-001-window-7',
          job_id: jobRef.id,
          position: 7,
          width_text: '270cm',
          length_text: '185cm',
          location: 'Kitchen',
          type: 'blind',
          curtain_yards: null,
          voile_yards: null,
          fabric_code: 'GS-26',
          remarks: null,
        },
        {
          id: 'sample-cur-001-window-8',
          job_id: jobRef.id,
          position: 8,
          width_text: '90cm',
          length_text: '140cm',
          location: 'Visitors washroom',
          type: 'blind',
          curtain_yards: null,
          voile_yards: null,
          fabric_code: 'GS-01',
          remarks: null,
        },
        {
          id: 'sample-cur-001-window-21',
          job_id: jobRef.id,
          position: 21,
          width_text: '240cm',
          length_text: '325cm (automation)',
          location: 'Upstairs bedroom 2',
          type: 'curtain',
          curtain_yards: 12,
          voile_yards: 12,
          fabric_code: '1688-11',
          remarks: '(automation)',
        },
      ],
      checklist_ticks: [],
    });
  });
  console.log('Seeded sample job CUR-001.');
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
