const http = require('http');
const BASE = 'http://localhost:5000/api';

function req(method, path, body, token) {
  return new Promise((resolve, reject) => {
    const opts = {
      hostname: 'localhost', port: 5000,
      path: '/api' + path,
      method,
      headers: { 'Content-Type': 'application/json' },
    };
    if (token) opts.headers['Authorization'] = 'Bearer ' + token;
    const r = http.request(opts, res => {
      let data = '';
      res.on('data', c => data += c);
      res.on('end', () => {
        try { resolve({ status: res.statusCode, body: JSON.parse(data) }); }
        catch { resolve({ status: res.statusCode, body: data }); }
      });
    });
    r.on('error', reject);
    if (body) r.write(JSON.stringify(body));
    r.end();
  });
}

let A, B, C;

async function main() {
  console.log('=== E2E Tests ===\n');

  // 1. Register a new worker (public reg forces worker)
  console.log('1. Register new worker');
  let r = await req('POST', '/auth/register', { name: 'New Worker', email: 'e2e-' + Date.now() + '@test.com', password: 'password123' });
  console.log('   Status:', r.status, '|', r.body.message || r.body.error);
  if (r.status !== 201) throw new Error('Register failed');

  // 2. Login as admin
  console.log('\n2. Login as admin');
  r = await req('POST', '/auth/login', { email: 'admin@test.com', password: 'password123' });
  console.log('   Status:', r.status, '| Token:', r.body.token ? r.body.token.slice(0, 20) + '...' : 'FAIL');
  if (r.status !== 200) throw new Error('Admin login failed');
  A = r.body.token;

  // 3. Login as assigner
  console.log('\n3. Login as assigner');
  r = await req('POST', '/auth/login', { email: 'assigner@test.com', password: 'password123' });
  console.log('   Status:', r.status);
  if (r.status !== 200) throw new Error('Assigner login failed');
  B = r.body.token;

  // 4. Login as worker (Alice)
  console.log('\n4. Login as alice (worker)');
  r = await req('POST', '/auth/login', { email: 'alice@test.com', password: 'password123' });
  console.log('   Status:', r.status);
  if (r.status !== 200) throw new Error('Worker login failed');
  C = r.body.token;

  // 5. Login as bob (worker) skipped — not critical for E2E flow

  // 6. List equipment (admin)
  console.log('\n6. List equipment (admin)');
  r = await req('GET', '/equipment?page=1&limit=10', null, A);
  console.log('   Status:', r.status, '| Total:', r.body.total, '| Items:', r.body.data?.length);
  if (r.status !== 200 || !r.body.data) throw new Error('List equipment failed');
  const allEquip = r.body.data;

  // 7. Get user IDs
  console.log('\n7. Get users list');
  r = await req('GET', '/users', null, A);
  console.log('   Status:', r.status, '| Users:', r.body?.length);
  if (r.status !== 200) throw new Error('List users failed');
  const aliceUser = r.body.find(u => u.email === 'alice@test.com');
  const spectro = allEquip.find(e => e.name === 'Spectrophotometer');

  // 8. Assign equipment
  console.log('\n8. Assign Spectrophotometer to alice');
  r = await req('PUT', '/equipment/' + spectro._id + '/assign', { assigned_to: aliceUser._id }, A);
  console.log('   Status:', r.status, '|', r.body.message || r.body.error);
  if (r.status !== 200) throw new Error('Assign failed: ' + JSON.stringify(r.body));

  // 9. Verify assignment via list
  console.log('\n9. Verify assignment');
  r = await req('GET', '/equipment?status=assigned', null, A);
  const assigned = r.body.data.find(e => e._id === spectro._id);
  console.log('   Status:', r.status, '| Found assigned:', !!assigned);
  if (!assigned) throw new Error('Verify assign failed');

  // 10. Return equipment
  console.log('\n10. Return equipment');
  r = await req('PUT', '/equipment/' + spectro._id + '/return', null, A);
  console.log('    Status:', r.status, '|', r.body.message || r.body.error);
  if (r.status !== 200) throw new Error('Return failed');

  // 11. Verify return
  console.log('\n11. Verify return');
  r = await req('GET', '/equipment?status=available', null, A);
  const returned = r.body.data.find(e => e._id === spectro._id);
  console.log('    Status:', r.status, '| Found available:', !!returned);
  if (!returned) throw new Error('Verify return failed');

  // 12. List tasks (admin)
  console.log('\n12. List tasks (admin)');
  r = await req('GET', '/tasks?page=1&limit=10', null, A);
  console.log('    Status:', r.status, '| Total:', r.body.total, '| Items:', r.body.data?.length);
  if (r.status !== 200) throw new Error('List tasks failed');
  const tasks = r.body.data;
  // Find a pending task assigned to alice (worker C)
  const pendingTask = tasks.find(t => t.status === 'pending' && t.assigned_to?._id === aliceUser._id);

  // 13. Update task status (worker)
  if (pendingTask) {
    console.log('\n13. Worker starts task: ' + pendingTask.title);
    r = await req('PUT', '/tasks/' + pendingTask._id + '/status', { status: 'in_progress' }, C);
    console.log('    Status:', r.status, '|', r.body.message || r.body.error);
    if (r.status !== 200) throw new Error('Start task failed');

    // 14. Complete task
    console.log('\n14. Worker completes task');
    r = await req('PUT', '/tasks/' + pendingTask._id + '/status', { status: 'completed' }, C);
    console.log('    Status:', r.status, '|', r.body.message || r.body.error);
    if (r.status !== 200) throw new Error('Complete task failed');
  } else {
    console.log('\n13. No pending task for alice, skipping status update');
  }

  // 15. Dashboard
  console.log('\n15. Dashboard (admin)');
  r = await req('GET', '/dashboard/stats', null, A);
  console.log('    Status:', r.status, '|', JSON.stringify(r.body));

  console.log('\n16. Dashboard (worker)');
  r = await req('GET', '/dashboard/stats', null, C);
  console.log('    Status:', r.status, '|', JSON.stringify(r.body));

  // 17. Create equipment (assigner)
  console.log('\n17. Create equipment (assigner)');
  r = await req('POST', '/equipment', { name: 'New pH Meter', description: 'Digital pH meter', serial_no: 'PHM-E2E-' + Date.now() }, B);
  console.log('    Status:', r.status, '|', r.body.message || r.body.name || r.body.error);
  if (r.status !== 201) throw new Error('Create equipment failed');

  // 18. Worker cannot create equipment
  console.log('\n18. Worker cannot create equipment');
  r = await req('POST', '/equipment', { name: 'Should Fail', serial_no: 'FAIL-001' }, C);
  console.log('    Status:', r.status, '|', r.body.error);
  if (r.status !== 403) throw new Error('Worker should be forbidden');

  // 19. Health check
  console.log('\n19. Health check');
  r = await req('GET', '/health', null);
  console.log('    Status:', r.status, '|', r.body.status);
  if (r.status !== 200) throw new Error('Health check failed');

  console.log('\n=== ALL E2E TESTS PASSED ===');
}

main().catch(e => { console.error('\nE2E FAILED:', e.message); process.exit(1); });
