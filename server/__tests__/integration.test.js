const request = require('supertest');
const express = require('express');
const jwt = require('jsonwebtoken');
const bcrypt = require('bcryptjs');
const mongoose = require('mongoose');

process.env.JWT_SECRET = 'integration_test_secret';
process.env.JWT_EXPIRES_IN = '1h';

const User = require('../models/User');
const Equipment = require('../models/Equipment');
const { Task } = require('../models/Task');
const EquipmentHistory = require('../models/EquipmentHistory');

const authRoutes = require('../routes/auth');
const userRoutes = require('../routes/users');
const equipmentRoutes = require('../routes/equipment');
const taskRoutes = require('../routes/tasks');
const dashboardRoutes = require('../routes/dashboard');

const MONGO_URI = (process.env.MONGO_TEST_URI || 'mongodb://127.0.0.1:27017/lab_management_test').replace('localhost', '127.0.0.1');

let app;
let adminToken, assignerToken, workerToken;
let adminUser, assignerUser, workerUser;

beforeAll(async () => {
  await mongoose.connect(MONGO_URI);
  await User.deleteMany({});
  await Equipment.deleteMany({});
  await Task.deleteMany({});
  await EquipmentHistory.deleteMany({});

  app = express();
  app.use(express.json({ limit: '10kb' }));
  app.use('/api/auth', authRoutes);
  app.use('/api/users', userRoutes);
  app.use('/api/equipment', equipmentRoutes);
  app.use('/api/tasks', taskRoutes);
  app.use('/api/dashboard', dashboardRoutes);

  const adminHashed = await bcrypt.hash('admin123', 10);
  const assignerHashed = await bcrypt.hash('assigner123', 10);
  const workerHashed = await bcrypt.hash('worker123', 10);

  adminUser = await User.create({ name: 'Admin User', email: 'admin@test.com', password: adminHashed, role: 'admin' });
  assignerUser = await User.create({ name: 'Assigner User', email: 'assigner@test.com', password: assignerHashed, role: 'task_assigner' });
  workerUser = await User.create({ name: 'Worker User', email: 'worker@test.com', password: workerHashed, role: 'worker' });

  adminToken = jwt.sign({ id: adminUser._id, name: adminUser.name, email: adminUser.email, role: adminUser.role }, 'integration_test_secret');
  assignerToken = jwt.sign({ id: assignerUser._id, name: assignerUser.name, email: assignerUser.email, role: assignerUser.role }, 'integration_test_secret');
  workerToken = jwt.sign({ id: workerUser._id, name: workerUser.name, email: workerUser.email, role: workerUser.role }, 'integration_test_secret');
});

afterAll(async () => {
  await mongoose.connection.db.dropDatabase();
  await mongoose.disconnect();
});

beforeEach(async () => {
  await Equipment.deleteMany({});
  await Task.deleteMany({});
  await EquipmentHistory.deleteMany({});
});

describe('Integration Tests (Real MongoDB)', () => {

  // ─── AUTH ───────────────────────────────────────────────

  describe('Auth', () => {
    it('should register a new user', async () => {
      const res = await request(app)
        .post('/api/auth/register')
        .send({ name: 'New User', email: 'new@test.com', password: 'password123' });

      expect(res.status).toBe(201);
      expect(res.body.token).toBeDefined();
      expect(res.body.user.role).toBe('worker');
    });

    it('should reject duplicate email on register', async () => {
      const res = await request(app)
        .post('/api/auth/register')
        .send({ name: 'Dup', email: 'admin@test.com', password: 'password123' });

      expect(res.status).toBe(400);
      expect(res.body.error).toContain('already');
    });

    it('should login with valid credentials', async () => {
      const res = await request(app)
        .post('/api/auth/login')
        .send({ email: 'admin@test.com', password: 'admin123' });

      expect(res.status).toBe(200);
      expect(res.body.token).toBeDefined();
    });

    it('should reject invalid password', async () => {
      const res = await request(app)
        .post('/api/auth/login')
        .send({ email: 'admin@test.com', password: 'wrongpass' });

      expect(res.status).toBe(401);
    });

    it('should reject deactivated account', async () => {
      await User.findByIdAndUpdate(adminUser._id, { is_active: false });
      const res = await request(app)
        .post('/api/auth/login')
        .send({ email: 'admin@test.com', password: 'admin123' });

      expect(res.status).toBe(403);
      expect(res.body.error).toContain('deactivated');
      await User.findByIdAndUpdate(adminUser._id, { is_active: true });
    });

    it('should refresh token', async () => {
      const res = await request(app)
        .post('/api/auth/refresh')
        .set('Authorization', `Bearer ${adminToken}`);

      expect(res.status).toBe(200);
      expect(res.body.token).toBeDefined();
    });
  });

  // ─── USERS ──────────────────────────────────────────────

  describe('Users', () => {
    it('should list all users for admin', async () => {
      const res = await request(app)
        .get('/api/users')
        .set('Authorization', `Bearer ${adminToken}`);

      expect(res.status).toBe(200);
      expect(res.body.length).toBeGreaterThanOrEqual(3);
    });

    it('should reject non-admin from listing users', async () => {
      const res = await request(app)
        .get('/api/users')
        .set('Authorization', `Bearer ${workerToken}`);

      expect(res.status).toBe(403);
    });

    it('should update user name', async () => {
      const res = await request(app)
        .put(`/api/users/${workerUser._id}`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ name: 'Updated Worker' });

      expect(res.status).toBe(200);
      const updated = await User.findById(workerUser._id);
      expect(updated.name).toBe('Updated Worker');
      await User.findByIdAndUpdate(workerUser._id, { name: 'Worker User' });
    });

    it('should not allow self-role-change', async () => {
      const res = await request(app)
        .put(`/api/users/${adminUser._id}`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ role: 'worker' });

      expect(res.status).toBe(400);
    });

    it('should change password as admin without current password', async () => {
      const res = await request(app)
        .put(`/api/users/${workerUser._id}/password`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ currentPassword: 'any', newPassword: 'newpass123' });

      expect(res.status).toBe(200);
    });
  });

  // ─── EQUIPMENT ──────────────────────────────────────────

  describe('Equipment', () => {
    it('should create equipment', async () => {
      const res = await request(app)
        .post('/api/equipment')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ name: 'Microscope', serial_no: 'SN-001', description: 'Lab microscope' });

      expect(res.status).toBe(201);
    });

    it('should reject duplicate serial_no', async () => {
      await Equipment.create({ name: 'Existing', serial_no: 'SN-DUP', created_by: adminUser._id });
      const res = await request(app)
        .post('/api/equipment')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ name: 'Duplicate', serial_no: 'SN-DUP' });

      expect(res.status).toBe(400);
      expect(res.body.error).toContain('already exists');
    });

    it('should list equipment with pagination', async () => {
      await Equipment.create([
        { name: 'Item 1', serial_no: 'SN-P1', created_by: adminUser._id },
        { name: 'Item 2', serial_no: 'SN-P2', created_by: adminUser._id },
      ]);

      const res = await request(app)
        .get('/api/equipment?limit=1&page=1')
        .set('Authorization', `Bearer ${adminToken}`);

      expect(res.status).toBe(200);
      expect(res.body.data).toHaveLength(1);
      expect(res.body.total).toBeGreaterThanOrEqual(2);
      expect(res.body.page).toBe(1);
    });

    it('should filter by status', async () => {
      await Equipment.create({ name: 'Avail', serial_no: 'SN-F1', status: 'available', created_by: adminUser._id });
      await Equipment.create({ name: 'Assigned', serial_no: 'SN-F2', status: 'assigned', assigned_to: workerUser._id, created_by: adminUser._id });

      const res = await request(app)
        .get('/api/equipment?status=assigned')
        .set('Authorization', `Bearer ${adminToken}`);

      expect(res.status).toBe(200);
      expect(res.body.data.every(e => e.status === 'assigned')).toBe(true);
    });

    it('should search equipment by name', async () => {
      await Equipment.create([
        { name: 'SearchScope 3000', serial_no: 'SN-S1', created_by: adminUser._id },
        { name: 'OtherItem', serial_no: 'SN-S2', created_by: adminUser._id },
      ]);

      const res = await request(app)
        .get('/api/equipment?search=SearchScope')
        .set('Authorization', `Bearer ${adminToken}`);

      expect(res.status).toBe(200);
      expect(res.body.data.length).toBeGreaterThanOrEqual(1);
    });

    it('should assign equipment to worker', async () => {
      const equip = await Equipment.create({ name: 'Assignable', serial_no: 'SN-AS1', created_by: adminUser._id });

      const res = await request(app)
        .put(`/api/equipment/${equip._id}/assign`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ assigned_to: workerUser._id.toString() });

      expect(res.status).toBe(200);

      const updated = await Equipment.findById(equip._id);
      expect(updated.status).toBe('assigned');
      expect(updated.assigned_to.toString()).toBe(workerUser._id.toString());
    });

    it('should reject assigning to non-existent user', async () => {
      const fakeId = new mongoose.Types.ObjectId();
      const equip = await Equipment.create({ name: 'BadAssign', serial_no: 'SN-BA1', created_by: adminUser._id });

      const res = await request(app)
        .put(`/api/equipment/${equip._id}/assign`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ assigned_to: fakeId.toString() });

      expect(res.status).toBe(400);
    });

    it('should return equipment', async () => {
      const equip = await Equipment.create({
        name: 'Returnable', serial_no: 'SN-RT1',
        status: 'assigned', assigned_to: workerUser._id,
        created_by: adminUser._id,
      });

      const res = await request(app)
        .put(`/api/equipment/${equip._id}/return`)
        .set('Authorization', `Bearer ${adminToken}`);

      expect(res.status).toBe(200);

      const updated = await Equipment.findById(equip._id);
      expect(updated.status).toBe('available');
      expect(updated.assigned_to).toBeNull();
    });

    it('should reject returning available equipment', async () => {
      const equip = await Equipment.create({ name: 'Available', serial_no: 'SN-RT2', created_by: adminUser._id });

      const res = await request(app)
        .put(`/api/equipment/${equip._id}/return`)
        .set('Authorization', `Bearer ${adminToken}`);

      expect(res.status).toBe(400);
    });

    it('should log history on assign', async () => {
      const equip = await Equipment.create({ name: 'HistoryItem', serial_no: 'SN-H1', created_by: adminUser._id });

      await request(app)
        .put(`/api/equipment/${equip._id}/assign`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ assigned_to: workerUser._id.toString() });

      const history = await EquipmentHistory.find({ equipment_id: equip._id, action: 'assigned' });
      expect(history.length).toBe(1);
    });

    it('should log history on return', async () => {
      const equip = await Equipment.create({
        name: 'HistoryReturn', serial_no: 'SN-H2',
        status: 'assigned', assigned_to: workerUser._id,
        created_by: adminUser._id,
      });

      await request(app)
        .put(`/api/equipment/${equip._id}/return`)
        .set('Authorization', `Bearer ${adminToken}`);

      const history = await EquipmentHistory.find({ equipment_id: equip._id, action: 'returned' });
      expect(history.length).toBe(1);
    });

    it('should delete equipment', async () => {
      const equip = await Equipment.create({ name: 'Deletable', serial_no: 'SN-DEL', created_by: adminUser._id });

      const res = await request(app)
        .delete(`/api/equipment/${equip._id}`)
        .set('Authorization', `Bearer ${adminToken}`);

      expect(res.status).toBe(200);
      const found = await Equipment.findById(equip._id);
      expect(found).not.toBeNull();
      expect(found.status).toBe('retired');
    });

    it('should reject worker from deleting equipment', async () => {
      const equip = await Equipment.create({ name: 'Safe', serial_no: 'SN-SAFE', created_by: adminUser._id });

      const res = await request(app)
        .delete(`/api/equipment/${equip._id}`)
        .set('Authorization', `Bearer ${workerToken}`);

      expect(res.status).toBe(403);
    });
  });

  // ─── TASKS ──────────────────────────────────────────────

  describe('Tasks', () => {
    it('should create a task', async () => {
      const res = await request(app)
        .post('/api/tasks')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ title: 'Test Task', assigned_to: workerUser._id.toString(), description: 'Do something' });

      expect(res.status).toBe(201);
    });

    it('should reject creating task for non-worker', async () => {
      const res = await request(app)
        .post('/api/tasks')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ title: 'Bad Task', assigned_to: assignerUser._id.toString() });

      expect(res.status).toBe(400);
      expect(res.body.error).toContain('worker');
    });

    it('should reject worker from creating task', async () => {
      const res = await request(app)
        .post('/api/tasks')
        .set('Authorization', `Bearer ${workerToken}`)
        .send({ title: 'Worker Task', assigned_to: workerUser._id.toString() });

      expect(res.status).toBe(403);
    });

    it('should list tasks for admin', async () => {
      await Task.create({ title: 'Task 1', assigned_by: adminUser._id, assigned_to: workerUser._id });
      await Task.create({ title: 'Task 2', assigned_by: assignerUser._id, assigned_to: workerUser._id });

      const res = await request(app)
        .get('/api/tasks')
        .set('Authorization', `Bearer ${adminToken}`);

      expect(res.status).toBe(200);
      expect(res.body.data.length).toBeGreaterThanOrEqual(2);
    });

    it('should filter tasks for worker', async () => {
      await Task.create({ title: 'My Task', assigned_by: adminUser._id, assigned_to: workerUser._id });
      await Task.create({ title: 'Other Task', assigned_by: adminUser._id, assigned_to: assignerUser._id });

      const res = await request(app)
        .get('/api/tasks')
        .set('Authorization', `Bearer ${workerToken}`);

      expect(res.status).toBe(200);
      expect(res.body.data.length).toBe(1);
      expect(res.body.data[0].title).toBe('My Task');
    });

    it('should update task status to in_progress', async () => {
      const task = await Task.create({ title: 'Progress Task', assigned_by: adminUser._id, assigned_to: workerUser._id });

      const res = await request(app)
        .put(`/api/tasks/${task._id}/status`)
        .set('Authorization', `Bearer ${workerToken}`)
        .send({ status: 'in_progress' });

      expect(res.status).toBe(200);
      const updated = await Task.findById(task._id);
      expect(updated.status).toBe('in_progress');
    });

    it('should complete a task', async () => {
      const task = await Task.create({
        title: 'Complete Task', assigned_by: adminUser._id,
        assigned_to: workerUser._id, status: 'in_progress',
      });

      const res = await request(app)
        .put(`/api/tasks/${task._id}/status`)
        .set('Authorization', `Bearer ${workerToken}`)
        .send({ status: 'completed' });

      expect(res.status).toBe(200);
      const updated = await Task.findById(task._id);
      expect(updated.status).toBe('completed');
      expect(updated.completed_at).toBeTruthy();
    });

    it('should reject worker updating anothers task', async () => {
      const task = await Task.create({ title: 'Other Task', assigned_by: adminUser._id, assigned_to: adminUser._id });

      const res = await request(app)
        .put(`/api/tasks/${task._id}/status`)
        .set('Authorization', `Bearer ${workerToken}`)
        .send({ status: 'in_progress' });

      expect(res.status).toBe(403);
    });

    it('should reject reverting to pending for worker', async () => {
      const task = await Task.create({
        title: 'Revert Task', assigned_by: adminUser._id,
        assigned_to: workerUser._id, status: 'in_progress',
      });

      const res = await request(app)
        .put(`/api/tasks/${task._id}/status`)
        .set('Authorization', `Bearer ${workerToken}`)
        .send({ status: 'pending' });

      expect(res.status).toBe(400);
    });

    it('should reject editing completed task', async () => {
      const task = await Task.create({
        title: 'Done Task', assigned_by: adminUser._id,
        assigned_to: workerUser._id, status: 'completed',
      });

      const res = await request(app)
        .put(`/api/tasks/${task._id}`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ title: 'Edited' });

      expect(res.status).toBe(400);
    });

    it('should delete task', async () => {
      const task = await Task.create({ title: 'Delete Me', assigned_by: adminUser._id, assigned_to: workerUser._id });

      const res = await request(app)
        .delete(`/api/tasks/${task._id}`)
        .set('Authorization', `Bearer ${adminToken}`);

      expect(res.status).toBe(200);
      const found = await Task.findById(task._id);
      expect(found).toBeNull();
    });

    it('should reject assigner deleting anothers task', async () => {
      const task = await Task.create({ title: 'Not Mine', assigned_by: adminUser._id, assigned_to: workerUser._id });

      const res = await request(app)
        .delete(`/api/tasks/${task._id}`)
        .set('Authorization', `Bearer ${assignerToken}`);

      expect(res.status).toBe(403);
    });
  });

  // ─── DASHBOARD ──────────────────────────────────────────

  describe('Dashboard', () => {
    it('should return admin stats', async () => {
      const res = await request(app)
        .get('/api/dashboard/stats')
        .set('Authorization', `Bearer ${adminToken}`);

      expect(res.status).toBe(200);
      expect(res.body.totalUsers).toBeGreaterThanOrEqual(3);
      expect(typeof res.body.totalEquipment).toBe('number');
      expect(typeof res.body.totalTasks).toBe('number');
    });

    it('should return worker stats', async () => {
      await Task.create({ title: 'My Task', assigned_by: adminUser._id, assigned_to: workerUser._id });
      await Equipment.create({
        name: 'My Equip', serial_no: 'SN-WS',
        assigned_to: workerUser._id, status: 'assigned',
        created_by: adminUser._id,
      });

      const res = await request(app)
        .get('/api/dashboard/stats')
        .set('Authorization', `Bearer ${workerToken}`);

      expect(res.status).toBe(200);
      expect(res.body.myEquipment).toBeGreaterThanOrEqual(1);
      expect(res.body.totalTasks).toBeGreaterThanOrEqual(1);
    });
  });

  // ─── RACE CONDITIONS ────────────────────────────────────

  describe('Race Conditions', () => {
    it('should handle concurrent equipment assign — only one succeeds', async () => {
      const equip = await Equipment.create({ name: 'RaceItem', serial_no: 'SN-RACE1', created_by: adminUser._id });

      const promises = Array.from({ length: 5 }, () =>
        request(app)
          .put(`/api/equipment/${equip._id}/assign`)
          .set('Authorization', `Bearer ${adminToken}`)
          .send({ assigned_to: workerUser._id.toString() })
      );

      const results = await Promise.all(promises);
      const successCount = results.filter(r => r.status === 200).length;
      expect(successCount).toBe(1);
    });

    it('should handle concurrent task status update — only one succeeds', async () => {
      const task = await Task.create({ title: 'Race Task', assigned_by: adminUser._id, assigned_to: workerUser._id });

      const promises = Array.from({ length: 5 }, () =>
        request(app)
          .put(`/api/tasks/${task._id}/status`)
          .set('Authorization', `Bearer ${workerToken}`)
          .send({ status: 'in_progress' })
      );

      const results = await Promise.all(promises);
      const successCount = results.filter(r => r.status === 200).length;
      expect(successCount).toBe(1);

      const updated = await Task.findById(task._id);
      expect(updated.status).toBe('in_progress');
    });

    it('should handle concurrent task completion — only one succeeds', async () => {
      const task = await Task.create({
        title: 'Race Complete', assigned_by: adminUser._id,
        assigned_to: workerUser._id, status: 'in_progress',
      });

      const promises = Array.from({ length: 5 }, () =>
        request(app)
          .put(`/api/tasks/${task._id}/status`)
          .set('Authorization', `Bearer ${workerToken}`)
          .send({ status: 'completed' })
      );

      const results = await Promise.all(promises);
      const successCount = results.filter(r => r.status === 200).length;
      expect(successCount).toBe(1);

      const updated = await Task.findById(task._id);
      expect(updated.status).toBe('completed');
      expect(updated.completed_at).toBeTruthy();
    });
  });

  // ─── EDGE CASES ─────────────────────────────────────────

  describe('Edge Cases', () => {
    it('should handle long equipment name (500 chars)', async () => {
      const longName = 'A'.repeat(500);
      const res = await request(app)
        .post('/api/equipment')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ name: longName, serial_no: 'SN-LONG' });

      expect(res.status).toBe(201);
    });

    it('should handle unicode in name and description', async () => {
      const res = await request(app)
        .post('/api/equipment')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ name: 'Café réservé 中文', description: '描述 with 🧪', serial_no: 'SN-UNI' });

      expect(res.status).toBe(201);
    });

    it('should handle special regex characters in search', async () => {
      await Equipment.create({ name: 'Test [Item] (1)', serial_no: 'SN-REGEX', created_by: adminUser._id });

      const res = await request(app)
        .get(`/api/equipment?search=${encodeURIComponent('[Item]')}`)
        .set('Authorization', `Bearer ${adminToken}`);

      expect(res.status).toBe(200);
      expect(res.body.data.length).toBeGreaterThanOrEqual(1);
    });

    it('should reject request without auth token', async () => {
      const res = await request(app).get('/api/equipment');
      expect(res.status).toBe(401);
    });

    it('should reject expired token', async () => {
      const expiredToken = jwt.sign(
        { id: adminUser._id, role: 'admin' },
        'integration_test_secret',
        { expiresIn: '0s' }
      );
      await new Promise(r => setTimeout(r, 1500));

      const res = await request(app)
        .get('/api/equipment')
        .set('Authorization', `Bearer ${expiredToken}`);

      expect(res.status).toBe(401);
      expect(res.body.error).toContain('expired');
    });
  });
});
