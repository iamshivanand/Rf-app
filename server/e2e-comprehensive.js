const http = require('http');

const BASE = 'http://localhost:5000/api';
let passed = 0, failed = 0;
const results = [];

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
    r.setTimeout(10000, () => { r.destroy(); reject(new Error('timeout')); });
    if (body) r.write(JSON.stringify(body));
    r.end();
  });
}

function test(name, fn) {
  return fn().then(r => {
    results.push({ name, status: r.pass ? 'PASS' : 'FAIL', detail: r.detail || '', expected: r.expected, actual: r.actual });
    if (r.pass) passed++; else { failed++; console.error('  FAIL:', name, '|', r.detail); }
  }).catch(e => {
    results.push({ name, status: 'ERROR', detail: e.message });
    failed++;
    console.error('  ERROR:', name, '|', e.message);
  });
}

function check(name, fn) {
  return fn().then(r => ({ pass: r.pass, detail: r.detail, expected: r.expected, actual: r.actual }));
}

async function main() {
  console.log('\n========== COMPREHENSIVE E2E TEST SUITE ==========\n');
  const startTime = Date.now();

  let AT, BT, CT, DT; // tokens: admin, assigner, alice(worker), bob(worker)
  let adminId, assignerId, aliceId, bobId;
  let equipId, taskId, commentId, attachmentId, notificationId;

  // ==================== AUTH ====================
  console.log('\n--- AUTH ---');

  await test('Register new worker', async () => {
    const r = await req('POST', '/auth/register', { name: 'E2E Worker', email: 'e2e-worker-' + Date.now() + '@test.com', password: 'password123' });
    return { pass: r.status === 201, detail: r.body.message || r.body.error, expected: 201, actual: r.status };
  });

  await test('Register forces worker role (not admin)', async () => {
    const r = await req('POST', '/auth/register', { name: 'E2E Reg', email: 'e2e-reg-' + Date.now() + '@test.com', password: 'password123', role: 'admin' });
    return { pass: r.status === 201 && r.body.user.role === 'worker', detail: 'role=' + (r.body.user?.role), expected: 'worker', actual: r.body.user?.role };
  });

  await test('Reject duplicate email', async () => {
    const r = await req('POST', '/auth/register', { name: 'Dup', email: 'admin@test.com', password: 'password123' });
    return { pass: r.status === 400, detail: r.body.error, expected: 400, actual: r.status };
  });

  await test('Reject invalid email', async () => {
    const r = await req('POST', '/auth/register', { name: 'Bad', email: 'notanemail', password: 'password123' });
    return { pass: r.status === 400, detail: r.body.error, expected: 400, actual: r.status };
  });

  await test('Reject short password', async () => {
    const r = await req('POST', '/auth/register', { name: 'Short', email: 'short-' + Date.now() + '@test.com', password: '12345' });
    return { pass: r.status === 400, detail: r.body.error, expected: 400, actual: r.status };
  });

  await test('Login admin', async () => {
    const r = await req('POST', '/auth/login', { email: 'admin@test.com', password: 'password123' });
    AT = r.body.token;
    adminId = r.body.user?.id;
    return { pass: r.status === 200 && !!AT, detail: 'token=' + (AT ? AT.slice(0, 15) + '...' : 'none'), expected: 200, actual: r.status };
  });

  await test('Login assigner', async () => {
    const r = await req('POST', '/auth/login', { email: 'assigner@test.com', password: 'password123' });
    BT = r.body.token;
    assignerId = r.body.user?.id;
    return { pass: r.status === 200, detail: '', expected: 200, actual: r.status };
  });

  await test('Login alice (worker)', async () => {
    const r = await req('POST', '/auth/login', { email: 'alice@test.com', password: 'password123' });
    CT = r.body.token;
    aliceId = r.body.user?.id;
    return { pass: r.status === 200, detail: '', expected: 200, actual: r.status };
  });

  await test('Login bob (worker)', async () => {
    const r = await req('POST', '/auth/login', { email: 'bob@test.com', password: 'password123' });
    DT = r.body.token;
    bobId = r.body.user?.id;
    return { pass: r.status === 200, detail: '', expected: 200, actual: r.status };
  });

  await test('Reject invalid password', async () => {
    const r = await req('POST', '/auth/login', { email: 'admin@test.com', password: 'wrongpassword' });
    return { pass: r.status === 401, detail: r.body.error, expected: 401, actual: r.status };
  });

  await test('Reject deactivated account login', async () => {
    await req('PUT', '/users/' + bobId, { is_active: false }, AT);
    const r = await req('POST', '/auth/login', { email: 'bob@test.com', password: 'password123' });
    await req('PUT', '/users/' + bobId, { is_active: true }, AT);
    return { pass: r.status === 403, detail: r.body.error, expected: 403, actual: r.status };
  });

  await test('Refresh token', async () => {
    const r = await req('POST', '/auth/refresh', null, AT);
    return { pass: r.status === 200 && !!r.body.token, detail: '', expected: 200, actual: r.status };
  });

  await test('Logout', async () => {
    const r = await req('POST', '/auth/logout', null, AT);
    return { pass: r.status === 200, detail: r.body.message, expected: 200, actual: r.status };
  });

  await test('Forgot password returns 200 (email may or may not exist)', async () => {
    const r = await req('POST', '/auth/forgot-password', { email: 'admin@test.com' });
    return { pass: r.status === 200, detail: r.body.message, expected: 200, actual: r.status };
  });

  await test('Forgot password rejects missing email', async () => {
    const r = await req('POST', '/auth/forgot-password', {});
    return { pass: r.status === 400, detail: r.body.error, expected: 400, actual: r.status };
  });

  await test('Reset password rejects short password', async () => {
    const r = await req('POST', '/auth/reset-password', { token: 'fake', password: '12345' });
    return { pass: r.status === 400, detail: r.body.error, expected: 400, actual: r.status };
  });

  await test('Send verification email', async () => {
    const r = await req('POST', '/auth/send-verification', null, AT);
    return { pass: r.status === 200 && !!r.body.token, detail: '', expected: 200, actual: r.status };
  });

  // ==================== USERS ====================
  console.log('\n--- USERS ---');

  await test('List users (admin only)', async () => {
    const r = await req('GET', '/users', null, AT);
    return { pass: r.status === 200 && Array.isArray(r.body), detail: 'count=' + r.body.length, expected: 200, actual: r.status };
  });

  await test('Reject non-admin from listing users', async () => {
    const r = await req('GET', '/users', null, CT);
    return { pass: r.status === 403, detail: r.body.error, expected: 403, actual: r.status };
  });

  await test('Filter users by role', async () => {
    const r = await req('GET', '/users?role=worker', null, AT);
    return { pass: r.status === 200 && r.body.every(u => u.role === 'worker'), detail: 'count=' + r.body.length, expected: 200, actual: r.status };
  });

  await test('Update user name', async () => {
    const r = await req('PUT', '/users/' + bobId, { name: 'Bob Updated' }, AT);
    return { pass: r.status === 200, detail: r.body.message, expected: 200, actual: r.status };
  });

  await test('Admin cannot change own role', async () => {
    const r = await req('PUT', '/users/' + adminId, { role: 'worker' }, AT);
    return { pass: r.status === 400, detail: r.body.error, expected: 400, actual: r.status };
  });

  await test('Change password as admin', async () => {
    const r = await req('PUT', '/users/' + bobId + '/password', { newPassword: 'newpass123' }, AT);
    await req('PUT', '/users/' + bobId + '/password', { newPassword: 'password123' }, AT);
    return { pass: r.status === 200, detail: r.body.message, expected: 200, actual: r.status };
  });

  await test('Reject short new password', async () => {
    const r = await req('PUT', '/users/' + bobId + '/password', { newPassword: '12345', currentPassword: 'password123' }, AT);
    return { pass: r.status === 400, detail: r.body.error, expected: 400, actual: r.status };
  });

  await test('Self-deletion prevented', async () => {
    const r = await req('DELETE', '/users/' + adminId, null, AT);
    return { pass: r.status === 400, detail: r.body.error, expected: 400, actual: r.status };
  });

  await test('Delete another user', async () => {
    const newUser = await req('POST', '/auth/register', { name: 'Delete Me', email: 'del-' + Date.now() + '@test.com', password: 'password123' });
    const userId = newUser.body.user?.id;
    if (!userId) return { pass: false, detail: 'no user id' };
    const r = await req('DELETE', '/users/' + userId, null, AT);
    return { pass: r.status === 200, detail: r.body.message, expected: 200, actual: r.status };
  });

  // ==================== EQUIPMENT ====================
  console.log('\n--- EQUIPMENT ---');

  let spectroId, microId;

  await test('Create equipment (admin)', async () => {
    const r = await req('POST', '/equipment', { name: 'Test Spectro', description: 'E2E test device', serial_no: 'E2E-SPEC-' + Date.now(), condition: 'fair' }, AT);
    spectroId = r.body.id;
    return { pass: r.status === 201, detail: r.body.message || r.body.error, expected: 201, actual: r.status };
  });

  await test('Create equipment (assigner)', async () => {
    const r = await req('POST', '/equipment', { name: 'Test Microscope', serial_no: 'E2E-MIC-' + Date.now(), condition: 'good' }, BT);
    microId = r.body.id;
    return { pass: r.status === 201, detail: r.body.message || r.body.error, expected: 201, actual: r.status };
  });

  await test('Worker cannot create equipment', async () => {
    const r = await req('POST', '/equipment', { name: 'Worker Item', serial_no: 'E2E-FAIL' }, CT);
    return { pass: r.status === 403, detail: r.body.error, expected: 403, actual: r.status };
  });

  await test('Reject duplicate serial_no', async () => {
    const dupSN = 'E2E-DUP-' + Date.now();
    const first = await req('POST', '/equipment', { name: 'First', serial_no: dupSN }, AT);
    const second = await req('POST', '/equipment', { name: 'Second', serial_no: dupSN }, AT);
    return { pass: first.status === 201 && second.status === 400, detail: 'first=' + first.status + ' second=' + second.status + ' ' + (second.body.error || ''), expected: '201 then 400', actual: first.status + ' then ' + second.status };
  });

  await test('List equipment with pagination', async () => {
    const r = await req('GET', '/equipment?page=1&limit=5', null, AT);
    return { pass: r.status === 200 && r.body.data && r.body.data.length <= 5, detail: 'total=' + r.body.total + ' page=' + r.body.page + ' limit=' + r.body.limit, expected: 200, actual: r.status };
  });

  await test('Filter equipment by status', async () => {
    const r = await req('GET', '/equipment?status=available', null, AT);
    return { pass: r.status === 200 && r.body.data.every(e => e.status === 'available'), detail: 'count=' + r.body.total, expected: 200, actual: r.status };
  });

  await test('Search equipment by name', async () => {
    const r = await req('GET', '/equipment?search=Test', null, AT);
    return { pass: r.status === 200, detail: 'found=' + r.body.total, expected: 200, actual: r.status };
  });

  await test('Search with regex special chars', async () => {
    const r = await req('GET', '/equipment?search=.*', null, AT);
    return { pass: r.status === 200, detail: 'found=' + r.body.total, expected: 200, actual: r.status };
  });

  await test('Update equipment', async () => {
    const r = await req('PUT', '/equipment/' + spectroId, { name: 'Updated Spectro', condition: 'damaged' }, AT);
    return { pass: r.status === 200, detail: r.body.message, expected: 200, actual: r.status };
  });

  await test('Worker cannot update equipment', async () => {
    const r = await req('PUT', '/equipment/' + spectroId, { name: 'Hack' }, CT);
    return { pass: r.status === 403, detail: r.body.error, expected: 403, actual: r.status };
  });

  await test('Assign equipment to worker', async () => {
    const r = await req('PUT', '/equipment/' + spectroId + '/assign', { assigned_to: aliceId, expected_return_date: '2026-08-01' }, AT);
    return { pass: r.status === 200, detail: r.body.message || r.body.error, expected: 200, actual: r.status };
  });

  await test('Reject assigning to non-existent user', async () => {
    const r = await req('PUT', '/equipment/' + microId + '/assign', { assigned_to: '000000000000000000000000' }, AT);
    return { pass: r.status === 400, detail: r.body.error, expected: 400, actual: r.status };
  });

  await test('Reject assigning already assigned equipment', async () => {
    const r = await req('PUT', '/equipment/' + spectroId + '/assign', { assigned_to: bobId }, AT);
    return { pass: r.status === 409, detail: r.body.error, expected: 409, actual: r.status };
  });

  await test('Return equipment', async () => {
    const r = await req('PUT', '/equipment/' + spectroId + '/return', null, AT);
    return { pass: r.status === 200, detail: r.body.message || r.body.error, expected: 200, actual: r.status };
  });

  await test('Reject returning available equipment', async () => {
    const r = await req('PUT', '/equipment/' + microId + '/return', null, AT);
    return { pass: r.status === 400, detail: r.body.error, expected: 400, actual: r.status };
  });

  await test('Equipment history exists after assign/return', async () => {
    // Re-assign then return to ensure history entry
    await req('PUT', '/equipment/' + spectroId + '/assign', { assigned_to: aliceId }, AT);
    await req('PUT', '/equipment/' + spectroId + '/return', null, AT);
    const r = await req('GET', '/equipment/' + spectroId + '/history', null, AT);
    return { pass: r.status === 200 && Array.isArray(r.body) && r.body.length >= 2, detail: 'history entries=' + (r.body?.length || 0), expected: 200, actual: r.status };
  });

  // Maintenance
  await test('Create maintenance record', async () => {
    const r = await req('POST', '/equipment/' + microId + '/maintenance', { description: 'Annual calibration', cost: 150, date: new Date().toISOString() }, AT);
    return { pass: r.status === 201, detail: r.body.message || r.body.error, expected: 201, actual: r.status };
  });

  await test('Get maintenance records', async () => {
    const r = await req('GET', '/equipment/' + microId + '/maintenance', null, AT);
    return { pass: r.status === 200 && Array.isArray(r.body.data), detail: 'count=' + r.body.data.length, expected: 200, actual: r.status };
  });

  await test('Equipment status becomes under_maintenance', async () => {
    // Need a fresh available equipment to put into maintenance
    const fresh = await req('POST', '/equipment', { name: 'Maint Test', serial_no: 'E2E-MAINT-' + Date.now() }, AT);
    const r = await req('POST', '/equipment/' + fresh.body.id + '/maintenance', { description: 'Test maint' }, AT);
    const check = await req('GET', '/equipment?search=Maint+Test', null, AT);
    const item = check.body.data?.[0];
    return { pass: r.status === 201 && item?.status === 'under_maintenance', detail: 'status=' + (item?.status), expected: 'under_maintenance', actual: item?.status };
  });

  // Soft delete (retire)
  await test('Delete equipment (soft-delete to retired)', async () => {
    const r = await req('DELETE', '/equipment/' + microId, null, AT);
    const check = await req('GET', '/equipment?search=Test+Microscope', null, AT);
    const item = check.body.data?.[0];
    return { pass: r.status === 200 && item?.status === 'retired', detail: 'status=' + (item?.status), expected: 'retired', actual: item?.status };
  });

  await test('Worker cannot delete equipment', async () => {
    const r = await req('DELETE', '/equipment/' + spectroId, null, CT);
    return { pass: r.status === 403, detail: r.body.error, expected: 403, actual: r.status };
  });

  // ==================== RACE CONDITIONS (Equipment) ====================
  console.log('\n--- RACE CONDITIONS (Equipment) ---');

  await test('Concurrent equipment assign — only one succeeds', async () => {
    const fresh = await req('POST', '/equipment', { name: 'Race Test', serial_no: 'E2E-RACE-' + Date.now() }, AT);
    const id = fresh.body.id;
    const promises = [];
    for (let i = 0; i < 5; i++) {
      promises.push(req('PUT', '/equipment/' + id + '/assign', { assigned_to: aliceId }, AT));
    }
    const results = await Promise.all(promises);
    const successCount = results.filter(r => r.status === 200).length;
    return { pass: successCount === 1, detail: successCount + ' succeeded out of 5', expected: 1, actual: successCount };
  });

  // ==================== TASKS ====================
  console.log('\n--- TASKS ---');

  await test('Create task (admin)', async () => {
    const r = await req('POST', '/tasks', { title: 'E2E Test Task', description: 'Comprehensive test', assigned_to: aliceId, priority: 'urgent', due_date: '2026-08-15T00:00:00Z', start_date: '2026-07-15T00:00:00Z' }, AT);
    taskId = r.body.id;
    return { pass: r.status === 201, detail: r.body.message || r.body.error, expected: 201, actual: r.status };
  });

  await test('Create task (assigner)', async () => {
    const r = await req('POST', '/tasks', { title: 'Assigner Task', assigned_to: bobId, priority: 'high' }, BT);
    return { pass: r.status === 201, detail: r.body.message || r.body.error, expected: 201, actual: r.status };
  });

  await test('Reject creating task for non-worker', async () => {
    const r = await req('POST', '/tasks', { title: 'Bad Task', assigned_to: adminId }, AT);
    return { pass: r.status === 400, detail: r.body.error, expected: 400, actual: r.status };
  });

  await test('Worker cannot create task', async () => {
    const r = await req('POST', '/tasks', { title: 'Worker Task', assigned_to: bobId }, CT);
    return { pass: r.status === 403, detail: r.body.error, expected: 403, actual: r.status };
  });

  await test('List tasks (admin sees all)', async () => {
    const r = await req('GET', '/tasks', null, AT);
    return { pass: r.status === 200 && r.body.data && r.body.data.length >= 7, detail: 'total=' + r.body.total, expected: 200, actual: r.status };
  });

  await test('Worker sees only own tasks', async () => {
    const r = await req('GET', '/tasks', null, CT);
    return { pass: r.status === 200 && r.body.data.every(t => t.assigned_to?._id === aliceId), detail: 'total=' + r.body.total, expected: 200, actual: r.status };
  });

  await test('Task response includes is_overdue field', async () => {
    const r = await req('GET', '/tasks', null, AT);
    const hasOverdue = r.body.data.some(t => t.is_overdue !== undefined);
    return { pass: r.status === 200 && hasOverdue, detail: 'is_overdue field present=' + hasOverdue, expected: true, actual: hasOverdue };
  });

  await test('Update task', async () => {
    const r = await req('PUT', '/tasks/' + taskId, { title: 'Updated E2E Task', priority: 'high', due_date: '2026-09-01T00:00:00Z' }, AT);
    return { pass: r.status === 200, detail: r.body.message, expected: 200, actual: r.status };
  });

  await test('Worker starts task', async () => {
    // Need a fresh task assigned to alice
    const fresh = await req('POST', '/tasks', { title: 'Status Test', assigned_to: aliceId }, AT);
    const r = await req('PUT', '/tasks/' + fresh.body.id + '/status', { status: 'in_progress' }, CT);
    return { pass: r.status === 200, detail: r.body.message || r.body.error, expected: 200, actual: r.status };
  });

  await test('Worker completes task', async () => {
    const fresh = await req('POST', '/tasks', { title: 'Complete Test', assigned_to: aliceId }, AT);
    await req('PUT', '/tasks/' + fresh.body.id + '/status', { status: 'in_progress' }, CT);
    const r = await req('PUT', '/tasks/' + fresh.body.id + '/status', { status: 'completed' }, CT);
    return { pass: r.status === 200, detail: r.body.message || r.body.error, expected: 200, actual: r.status };
  });

  await test('Worker cannot update others task', async () => {
    const fresh = await req('POST', '/tasks', { title: 'Bob Only', assigned_to: bobId }, AT);
    const r = await req('PUT', '/tasks/' + fresh.body.id + '/status', { status: 'in_progress' }, CT);
    return { pass: r.status === 403, detail: r.body.error, expected: 403, actual: r.status };
  });

  await test('Cannot revert to pending for worker', async () => {
    const fresh = await req('POST', '/tasks', { title: 'Revert Test', assigned_to: aliceId }, AT);
    await req('PUT', '/tasks/' + fresh.body.id + '/status', { status: 'in_progress' }, CT);
    const r = await req('PUT', '/tasks/' + fresh.body.id + '/status', { status: 'pending' }, CT);
    return { pass: r.status === 400, detail: r.body.error, expected: 400, actual: r.status };
  });

  await test('Cannot edit completed task', async () => {
    const fresh = await req('POST', '/tasks', { title: 'Edit Lock', assigned_to: aliceId }, AT);
    await req('PUT', '/tasks/' + fresh.body.id + '/status', { status: 'in_progress' }, CT);
    await req('PUT', '/tasks/' + fresh.body.id + '/status', { status: 'completed' }, CT);
    const r = await req('PUT', '/tasks/' + fresh.body.id, { title: 'Hack' }, AT);
    return { pass: r.status === 400, detail: r.body.error, expected: 400, actual: r.status };
  });

  await test('Reject invalid status', async () => {
    const r = await req('PUT', '/tasks/' + taskId + '/status', { status: 'invalid' }, AT);
    return { pass: r.status === 400, detail: r.body.error, expected: 400, actual: r.status };
  });

  // Comments
  await test('Add comment to task', async () => {
    const r = await req('POST', '/tasks/' + taskId + '/comments', { content: 'This is a test comment from the E2E suite' }, CT);
    commentId = r.body.id;
    return { pass: r.status === 201, detail: r.body.message || r.body.error, expected: 201, actual: r.status };
  });

  await test('Reject empty comment', async () => {
    const r = await req('POST', '/tasks/' + taskId + '/comments', { content: '   ' }, CT);
    return { pass: r.status === 400, detail: r.body.error, expected: 400, actual: r.status };
  });

  await test('List task comments', async () => {
    const r = await req('GET', '/tasks/' + taskId + '/comments', null, AT);
    return { pass: r.status === 200 && Array.isArray(r.body.data), detail: 'comments=' + r.body.total, expected: 200, actual: r.status };
  });

  // Activity
  await test('List task activity', async () => {
    const r = await req('GET', '/tasks/' + taskId + '/activity', null, AT);
    return { pass: r.status === 200 && Array.isArray(r.body.data), detail: 'activities=' + r.body.total, expected: 200, actual: r.status };
  });

  // Multi-assignees
  await test('Add assignee to task', async () => {
    const r = await req('POST', '/tasks/' + taskId + '/assignees', { user_id: bobId }, AT);
    return { pass: r.status === 201, detail: r.body.message || r.body.error, expected: 201, actual: r.status };
  });

  await test('Add duplicate assignee rejected', async () => {
    const r = await req('POST', '/tasks/' + taskId + '/assignees', { user_id: bobId }, AT);
    return { pass: r.status === 400, detail: r.body.error, expected: 400, actual: r.status };
  });

  await test('List task assignees', async () => {
    const r = await req('GET', '/tasks/' + taskId + '/assignees', null, AT);
    return { pass: r.status === 200 && Array.isArray(r.body.data), detail: 'assignees=' + r.body.data.length, expected: 200, actual: r.status };
  });

  await test('Remove assignee from task', async () => {
    const r = await req('DELETE', '/tasks/' + taskId + '/assignees/' + bobId, null, AT);
    return { pass: r.status === 200, detail: r.body.message, expected: 200, actual: r.status };
  });

  await test('Delete assigner-own task', async () => {
    const fresh = await req('POST', '/tasks', { title: 'Delete By Assigner', assigned_to: aliceId }, BT);
    const r = await req('DELETE', '/tasks/' + fresh.body.id, null, BT);
    return { pass: r.status === 200, detail: r.body.message, expected: 200, actual: r.status };
  });

  await test('Assigner cannot delete anothers task', async () => {
    const fresh = await req('POST', '/tasks', { title: 'Not Yours', assigned_to: aliceId }, AT);
    const r = await req('DELETE', '/tasks/' + fresh.body.id, null, BT);
    return { pass: r.status === 403, detail: r.body.error, expected: 403, actual: r.status };
  });

  // ==================== RACE CONDITIONS (Tasks) ====================
  console.log('\n--- RACE CONDITIONS (Tasks) ---');

  await test('Concurrent task status update — only one succeeds', async () => {
    const fresh = await req('POST', '/tasks', { title: 'Race Status', assigned_to: aliceId }, AT);
    const id = fresh.body.id;
    const promises = [];
    for (let i = 0; i < 5; i++) {
      promises.push(req('PUT', '/tasks/' + id + '/status', { status: 'in_progress' }, CT));
    }
    const results = await Promise.all(promises);
    const successCount = results.filter(r => r.status === 200).length;
    return { pass: successCount === 1, detail: successCount + ' succeeded out of 5', expected: 1, actual: successCount };
  });

  await test('Concurrent task completion — only one succeeds', async () => {
    const fresh = await req('POST', '/tasks', { title: 'Race Complete', assigned_to: aliceId }, AT);
    const id = fresh.body.id;
    await req('PUT', '/tasks/' + id + '/status', { status: 'in_progress' }, CT);
    const promises = [];
    for (let i = 0; i < 5; i++) {
      promises.push(req('PUT', '/tasks/' + id + '/status', { status: 'completed' }, CT));
    }
    const results = await Promise.all(promises);
    const successCount = results.filter(r => r.status === 200).length;
    return { pass: successCount === 1, detail: successCount + ' succeeded out of 5', expected: 1, actual: successCount };
  });

  // ==================== ATTACHMENTS ====================
  console.log('\n--- ATTACHMENTS ---');

  await test('Presign upload URL', async () => {
    const r = await req('POST', '/attachments/presign', { file_name: 'photo.jpg', file_type: 'image/jpeg', context_type: 'task', context_id: taskId }, AT);
    attachmentId = r.body.attachment_id;
    return { pass: r.status === 200 && !!r.body.upload_url, detail: 'attachment_id=' + (r.body.attachment_id || 'none'), expected: 200, actual: r.status };
  });

  await test('Confirm upload', async () => {
    const r = await req('POST', '/attachments/' + attachmentId + '/confirm', null, AT);
    return { pass: r.status === 200, detail: r.body.message, expected: 200, actual: r.status };
  });

  await test('List attachments for task', async () => {
    const r = await req('GET', '/attachments?context_type=task&context_id=' + taskId, null, AT);
    return { pass: r.status === 200 && Array.isArray(r.body.data), detail: 'count=' + r.body.data.length, expected: 200, actual: r.status };
  });

  await test('Reject presign without required fields', async () => {
    const r = await req('POST', '/attachments/presign', { file_name: 'test.jpg' }, AT);
    return { pass: r.status === 400, detail: r.body.error, expected: 400, actual: r.status };
  });

  // ==================== NOTIFICATIONS ====================
  console.log('\n--- NOTIFICATIONS ---');

  await test('Register device token', async () => {
    const r = await req('POST', '/notifications/register-device', { device_token: 'e2e-test-token', platform: 'android' }, CT);
    return { pass: r.status === 200, detail: r.body.message, expected: 200, actual: r.status };
  });

  await test('List notifications', async () => {
    const r = await req('GET', '/notifications', null, CT);
    notificationId = r.body.data?.[0]?._id;
    return { pass: r.status === 200 && Array.isArray(r.body.data), detail: 'total=' + r.body.total + ' unread=' + r.body.unread_count, expected: 200, actual: r.status };
  });

  await test('Mark notification as read', async () => {
    if (!notificationId) return { pass: true, detail: 'skipped — no notifications' };
    const r = await req('PUT', '/notifications/' + notificationId + '/read', null, CT);
    return { pass: r.status === 200, detail: r.body.message, expected: 200, actual: r.status };
  });

  await test('Mark all notifications as read', async () => {
    const r = await req('PUT', '/notifications/read-all', null, CT);
    return { pass: r.status === 200, detail: r.body.message, expected: 200, actual: r.status };
  });

  // ==================== DASHBOARD ====================
  console.log('\n--- DASHBOARD ---');

  await test('Dashboard admin stats', async () => {
    const r = await req('GET', '/dashboard/stats', null, AT);
    const hasKeys = r.body.totalUsers !== undefined && r.body.totalEquipment !== undefined && r.body.totalTasks !== undefined;
    return { pass: r.status === 200 && hasKeys, detail: JSON.stringify(r.body), expected: 200, actual: r.status };
  });

  await test('Dashboard assigner stats', async () => {
    const r = await req('GET', '/dashboard/stats', null, BT);
    const hasKeys = r.body.totalEquipment !== undefined && r.body.totalTasks !== undefined;
    return { pass: r.status === 200 && hasKeys, detail: JSON.stringify(r.body), expected: 200, actual: r.status };
  });

  await test('Dashboard worker stats', async () => {
    const r = await req('GET', '/dashboard/stats', null, CT);
    const hasKeys = r.body.myEquipment !== undefined && r.body.totalTasks !== undefined;
    return { pass: r.status === 200 && hasKeys, detail: JSON.stringify(r.body), expected: 200, actual: r.status };
  });

  // ==================== EDGE CASES ====================
  console.log('\n--- EDGE CASES ---');

  await test('Long equipment name (500 chars)', async () => {
    const longName = 'A'.repeat(500);
    const r = await req('POST', '/equipment', { name: longName, serial_no: 'E2E-LONG-' + Date.now() }, AT);
    return { pass: r.status === 201, detail: 'created long name', expected: 201, actual: r.status };
  });

  await test('Unicode in name and description', async () => {
    const r = await req('POST', '/equipment', { name: '测试设备 Микроскоп', description: '描述 на русском', serial_no: 'E2E-UNI-' + Date.now() }, AT);
    return { pass: r.status === 201, detail: 'created unicode', expected: 201, actual: r.status };
  });

  await test('Expired token rejected', async () => {
    const expiredToken = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpZCI6IjExMTEiLCJyb2xlIjoid29ya2VyIiwiaWF0IjoxNTE2MjM5MDIyLCJleHAiOjE1MTYyMzkwMjJ9.4cTVfR5VqO1nK5Q8xPc9VnK5Q8xPc9VnK5Q8xPc9VnK5Q8xPc9Vg';
    const r = await req('GET', '/equipment', null, expiredToken);
    return { pass: r.status === 401, detail: r.body.error, expected: 401, actual: r.status };
  });

  await test('No auth token rejected', async () => {
    const r = await req('GET', '/equipment', null);
    return { pass: r.status === 401, detail: r.body.error, expected: 401, actual: r.status };
  });

  await test('Health check returns ok', async () => {
    const r = await req('GET', '/health', null);
    return { pass: r.status === 200 && r.body.status === 'ok', detail: '', expected: 200, actual: r.status };
  });

  await test('Unknown route returns 404', async () => {
    const r = await req('GET', '/nonexistent', null);
    return { pass: r.status === 404, detail: r.body.error, expected: 404, actual: r.status };
  });

  // ==================== SUMMARY ====================
  const elapsed = ((Date.now() - startTime) / 1000).toFixed(1);
  console.log('\n========== TEST SUMMARY ==========');
  console.log(`Total: ${passed + failed}  |  Passed: ${passed}  |  Failed: ${failed}  |  Time: ${elapsed}s\n`);

  // Detailed report
  console.log('\n========== DETAILED REPORT ==========');
  for (const r of results) {
    const icon = r.status === 'PASS' ? '✅' : r.status === 'FAIL' ? '❌' : '⚠️';
    console.log(`${icon} ${r.status}: ${r.name}`);
    if (r.detail) console.log(`     Detail: ${r.detail}`);
    if (r.expected !== undefined && r.actual !== undefined) console.log(`     Expected: ${r.expected} | Actual: ${r.actual}`);
  }

  console.log(`\nPass rate: ${(passed / (passed + failed) * 100).toFixed(1)}% (${passed}/${passed + failed})`);
  console.log(`\nCredentials for manual testing:`);
  console.log(`  admin@test.com / password123 (admin)`);
  console.log(`  assigner@test.com / password123 (task_assigner)`);
  console.log(`  alice@test.com / password123 (worker)`);
  console.log(`  bob@test.com / password123 (worker)`);
}

main().catch(e => { console.error('\nFATAL:', e.message); process.exit(1); });
