const request = require('supertest');
const express = require('express');
const jwt = require('jsonwebtoken');

process.env.JWT_SECRET = 'test_secret';
process.env.JWT_EXPIRES_IN = '1h';

jest.mock('../models/User', () => ({ countDocuments: jest.fn() }));
jest.mock('../models/Equipment', () => ({ countDocuments: jest.fn() }));
jest.mock('../models/Task', () => ({ Task: { countDocuments: jest.fn() } }));

const User = require('../models/User');
const Equipment = require('../models/Equipment');
const { Task } = require('../models/Task');
const dashboardRoutes = require('../routes/dashboard');

const app = express();
app.use(express.json());
app.use('/api/dashboard', dashboardRoutes);

const adminToken = jwt.sign({ id: 'admin-1', role: 'admin' }, 'test_secret');
const assignerToken = jwt.sign({ id: 'assigner-1', role: 'task_assigner' }, 'test_secret');
const workerToken = jwt.sign({ id: 'worker-1', role: 'worker' }, 'test_secret');

describe('Dashboard Routes', () => {
  beforeEach(() => { jest.clearAllMocks(); });

  it('should return admin stats', async () => {
    User.countDocuments.mockResolvedValue(5);
    Equipment.countDocuments.mockResolvedValueOnce(10).mockResolvedValueOnce(6).mockResolvedValueOnce(4);
    Task.countDocuments.mockResolvedValueOnce(8).mockResolvedValueOnce(3).mockResolvedValueOnce(2).mockResolvedValueOnce(3);

    const res = await request(app)
      .get('/api/dashboard/stats')
      .set('Authorization', `Bearer ${adminToken}`);

    expect(res.status).toBe(200);
    expect(res.body.totalUsers).toBe(5);
    expect(res.body.totalEquipment).toBe(10);
    expect(res.body.pendingTasks).toBe(3);
  });

  it('should return worker stats', async () => {
    Equipment.countDocuments.mockResolvedValue(2);
    Task.countDocuments.mockResolvedValueOnce(4).mockResolvedValueOnce(1).mockResolvedValueOnce(1).mockResolvedValueOnce(2);

    const res = await request(app)
      .get('/api/dashboard/stats')
      .set('Authorization', `Bearer ${workerToken}`);

    expect(res.status).toBe(200);
    expect(res.body.myEquipment).toBe(2);
    expect(res.body.completedTasks).toBe(2);
  });

  it('should return assigner stats', async () => {
    Equipment.countDocuments.mockResolvedValueOnce(10).mockResolvedValueOnce(6);
    Task.countDocuments.mockResolvedValueOnce(5).mockResolvedValueOnce(2).mockResolvedValueOnce(1).mockResolvedValueOnce(2);

    const res = await request(app)
      .get('/api/dashboard/stats')
      .set('Authorization', `Bearer ${assignerToken}`);

    expect(res.status).toBe(200);
    expect(res.body.availableEquipment).toBe(6);
    expect(res.body.totalTasks).toBe(5);
  });

  it('should reject unauthenticated request', async () => {
    const res = await request(app).get('/api/dashboard/stats');
    expect(res.status).toBe(401);
  });
});
