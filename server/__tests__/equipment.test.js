const request = require('supertest');
const express = require('express');
const jwt = require('jsonwebtoken');

process.env.JWT_SECRET = 'test_secret';
process.env.JWT_EXPIRES_IN = '1h';

const mockSession = {
  startTransaction: jest.fn(),
  commitTransaction: jest.fn(),
  abortTransaction: jest.fn(),
  endSession: jest.fn(),
};

jest.mock('../config/db', () => ({
  mongoose: {
    startSession: jest.fn().mockResolvedValue(mockSession),
  },
}));

jest.mock('../models/Equipment', () => ({
  findOne: jest.fn(),
  findById: jest.fn(),
  create: jest.fn(),
  findByIdAndUpdate: jest.fn(),
  findOneAndUpdate: jest.fn(),
  findByIdAndDelete: jest.fn(),
  find: jest.fn(),
  countDocuments: jest.fn(),
}));

jest.mock('../models/EquipmentHistory', () => ({
  create: jest.fn(),
  find: jest.fn(),
}));

jest.mock('../models/User', () => ({
  findOne: jest.fn(),
  findById: jest.fn(),
}));

const Equipment = require('../models/Equipment');
const EquipmentHistory = require('../models/EquipmentHistory');
const User = require('../models/User');
const equipmentRoutes = require('../routes/equipment');

const app = express();
app.use(express.json());
app.use('/api/equipment', equipmentRoutes);

const adminToken = jwt.sign({ id: 'admin-1', name: 'Admin', email: 'admin@test.com', role: 'admin' }, 'test_secret');
const workerToken = jwt.sign({ id: 'worker-1', name: 'Worker', email: 'worker@test.com', role: 'worker' }, 'test_secret');

describe('Equipment Routes', () => {
  beforeEach(() => { jest.clearAllMocks(); });

  describe('GET /api/equipment', () => {
    it('should list equipment for any authenticated user', async () => {
      Equipment.countDocuments.mockResolvedValue(1);
      Equipment.find.mockReturnValue({
        populate: jest.fn().mockReturnValue({
          sort: jest.fn().mockReturnValue({
            skip: jest.fn().mockReturnValue({
              limit: jest.fn().mockResolvedValue([{ id: 'eq-1', name: 'Scope', serial_no: 'SN001', status: 'available' }]),
            }),
          }),
        }),
      });

      const res = await request(app)
        .get('/api/equipment')
        .set('Authorization', `Bearer ${workerToken}`);

      expect(res.status).toBe(200);
      expect(res.body.data).toHaveLength(1);
      expect(res.body.total).toBe(1);
    });
  });

  describe('POST /api/equipment', () => {
    it('should create equipment for admin', async () => {
      Equipment.create.mockResolvedValue({ _id: 'new-eq' });

      const res = await request(app)
        .post('/api/equipment')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ name: 'Microscope', serial_no: 'SN-001' });

      expect(res.status).toBe(201);
    });

    it('should reject worker from creating equipment', async () => {
      const res = await request(app)
        .post('/api/equipment')
        .set('Authorization', `Bearer ${workerToken}`)
        .send({ name: 'Microscope', serial_no: 'SN-001' });

      expect(res.status).toBe(403);
    });

    it('should reject missing fields', async () => {
      const res = await request(app)
        .post('/api/equipment')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ name: 'Microscope' });

      expect(res.status).toBe(400);
    });

    it('should reject duplicate serial number', async () => {
      Equipment.create.mockRejectedValue({ code: 11000 });

      const res = await request(app)
        .post('/api/equipment')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ name: 'Microscope', serial_no: 'SN-001' });

      expect(res.status).toBe(400);
      expect(res.body.error).toContain('already exists');
    });
  });

  describe('PUT /api/equipment/:id', () => {
    it('should update equipment', async () => {
      Equipment.findById.mockResolvedValue({ _id: 'eq-1', name: 'Old', serial_no: 'SN001', status: 'available' });
      Equipment.findByIdAndUpdate.mockResolvedValue({});

      const res = await request(app)
        .put('/api/equipment/eq-1')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ name: 'Updated Scope' });

      expect(res.status).toBe(200);
    });

    it('should return 404 for non-existent equipment', async () => {
      Equipment.findById.mockResolvedValue(null);

      const res = await request(app)
        .put('/api/equipment/eq-999')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ name: 'Ghost' });

      expect(res.status).toBe(404);
    });
  });

  describe('PUT /api/equipment/:id/assign', () => {
    it('should assign available equipment', async () => {
      User.findById.mockResolvedValue({ _id: 'worker-1', role: 'worker' });
      Equipment.findOneAndUpdate.mockResolvedValue({ _id: 'eq-1', status: 'assigned' });
      EquipmentHistory.create.mockResolvedValue([]);

      const res = await request(app)
        .put('/api/equipment/eq-1/assign')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ assigned_to: 'worker-1' });

      expect(res.status).toBe(200);
    });

    it('should reject assigning to non-existent user', async () => {
      User.findById.mockResolvedValue(null);

      const res = await request(app)
        .put('/api/equipment/eq-1/assign')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ assigned_to: 'ghost-user' });

      expect(res.status).toBe(400);
    });
  });

  describe('PUT /api/equipment/:id/return', () => {
    it('should return assigned equipment', async () => {
      Equipment.findById.mockReturnValue({
        session: jest.fn().mockResolvedValue({ _id: 'eq-1', status: 'assigned', assigned_to: 'worker-1' }),
      });
      Equipment.findOneAndUpdate.mockResolvedValue({ _id: 'eq-1', status: 'available', assigned_to: null });
      EquipmentHistory.create.mockResolvedValue([]);

      const res = await request(app)
        .put('/api/equipment/eq-1/return')
        .set('Authorization', `Bearer ${adminToken}`);

      expect(res.status).toBe(200);
    });

    it('should reject returning available equipment', async () => {
      Equipment.findById.mockReturnValue({
        session: jest.fn().mockResolvedValue({ _id: 'eq-1', status: 'available' }),
      });

      const res = await request(app)
        .put('/api/equipment/eq-1/return')
        .set('Authorization', `Bearer ${adminToken}`);

      expect(res.status).toBe(400);
    });
  });

  describe('DELETE /api/equipment/:id', () => {
    it('should delete equipment', async () => {
      Equipment.findById.mockResolvedValue({ _id: 'eq-1' });
      Equipment.findByIdAndDelete.mockResolvedValue({});

      const res = await request(app)
        .delete('/api/equipment/eq-1')
        .set('Authorization', `Bearer ${adminToken}`);

      expect(res.status).toBe(200);
    });

    it('should reject worker from deleting', async () => {
      const res = await request(app)
        .delete('/api/equipment/eq-1')
        .set('Authorization', `Bearer ${workerToken}`);

      expect(res.status).toBe(403);
    });
  });
});
