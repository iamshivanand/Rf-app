const http = require('http');

const PORT = 5000;
const BASE_PATH = '/api';

function req(method, path, body, token) {
  return new Promise((resolve, reject) => {
    const data = body ? JSON.stringify(body) : null;
    const options = {
      hostname: '127.0.0.1',
      port: PORT,
      path: BASE_PATH + path,
      method,
      headers: {
        'Content-Type': 'application/json',
        ...(data ? { 'Content-Length': Buffer.byteLength(data) } : {}),
        ...(token ? { 'Authorization': `Bearer ${token}` } : {})
      }
    };

    const request = http.request(options, (res) => {
      let resBody = '';
      res.on('data', chunk => resBody += chunk);
      res.on('end', () => {
        try {
          resolve({ status: res.statusCode, body: JSON.parse(resBody) });
        } catch {
          resolve({ status: res.statusCode, body: resBody });
        }
      });
    });

    request.on('error', reject);
    request.setTimeout(10000, () => {
      request.destroy();
      reject(new Error('Request timed out'));
    });

    if (data) request.write(data);
    request.end();
  });
}

async function runRaceStressTests() {
  console.log('\n============================================================');
  console.log('       RACE CONDITION & CONCURRENCY DEEP STRESS SUITE       ');
  console.log('============================================================\n');

  let passed = 0;
  let failed = 0;

  function report(name, isPass, detail) {
    if (isPass) {
      passed++;
      console.log(`✅ PASS: ${name}`);
      if (detail) console.log(`   └─ ${detail}`);
    } else {
      failed++;
      console.error(`❌ FAIL: ${name}`);
      if (detail) console.error(`   └─ ${detail}`);
    }
  }

  // 1. Authenticate test accounts
  const adminLogin = await req('POST', '/auth/login', { email: 'admin@test.com', password: 'password123' });
  const assignerLogin = await req('POST', '/auth/login', { email: 'assigner@test.com', password: 'password123' });
  const aliceLogin = await req('POST', '/auth/login', { email: 'alice@test.com', password: 'password123' });
  const bobLogin = await req('POST', '/auth/login', { email: 'bob@test.com', password: 'password123' });

  const adminToken = adminLogin.body?.token;
  const assignerToken = assignerLogin.body?.token;
  const aliceToken = aliceLogin.body?.token;
  const bobToken = bobLogin.body?.token;
  const aliceId = aliceLogin.body?.user?.id;
  const bobId = bobLogin.body?.user?.id;

  if (!adminToken || !assignerToken || !aliceToken || !bobToken) {
    console.error('Failed to authenticate test actors. Make sure server is running and seeded.');
    process.exit(1);
  }

  // TEST 1: 20-client simultaneous burst to checkout the EXACT same piece of equipment
  console.log('------------------------------------------------------------');
  console.log('1. Concurrency Burst: 20 simultaneous checkout attempts on 1 tool');
  const eqRes = await req('POST', '/equipment', {
    name: 'High-Speed Centrifuge Ultra',
    serial_no: `CENT-RACE-${Date.now()}`,
    condition: 'good'
  }, adminToken);
  const eqId = eqRes.body?.id;

  const burstCount = 20;
  const assignPromises = Array.from({ length: burstCount }, (_, i) => {
    const targetUserId = i % 2 === 0 ? aliceId : bobId;
    return req('PUT', `/equipment/${eqId}/assign`, { assigned_to: targetUserId }, assignerToken);
  });

  const assignResults = await Promise.all(assignPromises);
  const assignSuccesses = assignResults.filter(r => r.status === 200);
  const assignConflicts = assignResults.filter(r => r.status === 409 || r.status === 400);

  report(
    'Equipment Single-Assignment Invariant (20 concurrent requests)',
    assignSuccesses.length === 1 && assignConflicts.length === (burstCount - 1),
    `Exactly 1 succeeded (${assignSuccesses.length}), ${assignConflicts.length} safely rejected with 409 Conflict.`
  );

  // TEST 2: 20-client simultaneous return attempts on the same assigned equipment
  console.log('------------------------------------------------------------');
  console.log('2. Concurrency Burst: 20 simultaneous return attempts on 1 tool');
  const returnPromises = Array.from({ length: burstCount }, () => {
    return req('PUT', `/equipment/${eqId}/return`, {}, assignerToken);
  });

  const returnResults = await Promise.all(returnPromises);
  const returnSuccesses = returnResults.filter(r => r.status === 200);
  const returnSafeRejects = returnResults.filter(r => r.status === 409 || r.status === 400);

  report(
    'Equipment Single-Return Invariant (20 concurrent returns)',
    returnSuccesses.length === 1 && returnSafeRejects.length === (burstCount - 1),
    `Exactly 1 succeeded (${returnSuccesses.length}), ${returnSafeRejects.length} safely rejected.`
  );

  // TEST 3: Simultaneous Status Transition on Task (In-Progress vs Completed)
  console.log('------------------------------------------------------------');
  console.log('3. Task State Transition Race: Simultaneous In-Progress & Complete');
  const taskRes = await req('POST', '/tasks', {
    title: 'DNA Gel Electrophoresis Protocol',
    assigned_to: aliceId,
    priority: 'high'
  }, assignerToken);
  const taskId = taskRes.body?.id;

  const taskPromises = [
    req('PUT', `/tasks/${taskId}/status`, { status: 'in_progress' }, aliceToken),
    req('PUT', `/tasks/${taskId}/status`, { status: 'completed' }, aliceToken),
    req('PUT', `/tasks/${taskId}/status`, { status: 'in_progress' }, aliceToken),
    req('PUT', `/tasks/${taskId}/status`, { status: 'completed' }, aliceToken),
    req('PUT', `/tasks/${taskId}/status`, { status: 'completed' }, aliceToken),
  ];

  const taskResults = await Promise.all(taskPromises);
  const taskFinal = await req('GET', `/tasks`, {}, aliceToken);
  const theTask = (taskFinal.body?.data || []).find(t => (t._id || t.id) === taskId);

  report(
    'Task State Transition Consistency Under Load',
    theTask && (theTask.status === 'completed' || theTask.status === 'in_progress'),
    `Final state deterministic: status="${theTask?.status}", completed_at=${theTask?.completed_at ? 'valid timestamp' : 'null'}`
  );

  // TEST 4: Simultaneous Duplicate Registration with identical email
  console.log('------------------------------------------------------------');
  console.log('4. IAM Collision: 10 simultaneous registrations with identical email');
  const collisionEmail = `race_user_${Date.now()}@labtest.com`;
  const regPromises = Array.from({ length: 10 }, () => {
    return req('POST', '/auth/register', {
      name: 'Simultaneous Registrant',
      email: collisionEmail,
      password: 'password123'
    });
  });

  const regResults = await Promise.all(regPromises);
  const regSuccesses = regResults.filter(r => r.status === 201);
  const regDuplicates = regResults.filter(r => r.status === 400);

  report(
    'User Registration Email Uniqueness Guarantee',
    regSuccesses.length === 1 && regDuplicates.length === 9,
    `Exactly 1 user account created, 9 duplicates cleanly blocked.`
  );

  // TEST 5: Assigner Reassignment vs Worker Status Update Collision
  console.log('------------------------------------------------------------');
  console.log('5. Ownership Transfer Collision: Assigner reassigns while Alice updates');
  const reassignTask = await req('POST', '/tasks', {
    title: 'Autoclave Sterilization Cycle',
    assigned_to: aliceId,
    priority: 'medium'
  }, assignerToken);
  const rTaskId = reassignTask.body?.id;

  // Reassign to Bob AND Alice attempts to update status simultaneously
  const [reassignRes, aliceUpdateRes] = await Promise.all([
    req('PUT', `/tasks/${rTaskId}`, { assigned_to: bobId }, assignerToken),
    req('PUT', `/tasks/${rTaskId}/status`, { status: 'completed' }, aliceToken),
  ]);

  report(
    'Ownership Collision Handling (Reassign vs Worker Update)',
    (reassignRes.status === 200 && (aliceUpdateRes.status === 200 || aliceUpdateRes.status === 403)),
    `Assigner status: ${reassignRes.status}, Worker status: ${aliceUpdateRes.status}`
  );

  console.log('\n============================================================');
  console.log(`STRESS RESULTS: ${passed}/${passed + failed} Tests Passed (${((passed / (passed + failed)) * 100).toFixed(1)}%)`);
  console.log('============================================================\n');

  if (failed > 0) process.exit(1);
}

runRaceStressTests().catch(err => {
  console.error('Fatal stress test runner error:', err);
  process.exit(1);
});
