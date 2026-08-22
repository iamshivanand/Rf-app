const request = require('supertest');
const express = require('express');
const jwt = require('jsonwebtoken');

process.env.JWT_SECRET = 'test_secret';

jest.mock('../models/User', () => ({
  findOne: jest.fn(),
  findById: jest.fn(),
  create: jest.fn(),
  findByIdAndUpdate: jest.fn(),
  findByIdAndDelete: jest.fn(),
  find: jest.fn(),
  countDocuments: jest.fn(),
}));

const User = require('../models/User');
const userRoutes = require('../routes/users');

const app = express();
app.use(express.json());
app.use('/api/users', userRoutes);

const adminToken = jwt.sign({ id: 'admin-1', name: 'Admin', email: 'admin@test.com', role: 'admin' }, 'test_secret');
const workerToken = jwt.sign({ id: 'worker-1', name: 'Worker', email: 'worker@test.com', role: 'worker' }, 'test_secret');

describe('Users Routes', () => {
  beforeEach(() => { jest.clearAllMocks(); });

  describe('GET /api/users', () => {
    it('should list users for admin', async () => {
      User.find.mockReturnValue({
        select: jest.fn().mockReturnValue({ sort: jest.fn().mockResolvedValue([{ name: 'User1' }, { name: 'User2' }]) }),
      });

      const res = await request(app)
        .get('/api/users')
        .set('Authorization', `Bearer ${adminToken}`);

      expect(res.status).toBe(200);
      expect(res.body).toHaveLength(2);
    });

    it('should reject non-admin', async () => {
      const res = await request(app)
        .get('/api/users')
        .set('Authorization', `Bearer ${workerToken}`);

      expect(res.status).toBe(403);
    });
  });

  describe('PUT /api/users/:id', () => {
    it('should update user', async () => {
      User.findById.mockResolvedValue({ _id: 'user-2', name: 'Old', email: 'old@test.com', role: 'worker' });
      User.findOne.mockResolvedValue(null);
      User.findByIdAndUpdate.mockResolvedValue({});

      const res = await request(app)
        .put('/api/users/user-2')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ name: 'New Name' });

      expect(res.status).toBe(200);
    });

    it('should not allow admin to change own role', async () => {
      const res = await request(app)
        .put('/api/users/admin-1')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ role: 'worker' });

      expect(res.status).toBe(400);
    });
  });

  describe('DELETE /api/users/:id', () => {
    it('should not allow self-deletion', async () => {
      const res = await request(app)
        .delete('/api/users/admin-1')
        .set('Authorization', `Bearer ${adminToken}`);

      expect(res.status).toBe(400);
    });

    it('should delete another user', async () => {
      User.findById.mockResolvedValue({ _id: 'user-2', name: 'Other' });
      User.findByIdAndDelete.mockResolvedValue({});

      const res = await request(app)
        .delete('/api/users/user-2')
        .set('Authorization', `Bearer ${adminToken}`);

      expect(res.status).toBe(200);
    });
  });

  describe('PUT /api/users/:id/password', () => {
    it('should allow admin to change without current password', async () => {
      User.findById.mockResolvedValue({ _id: 'user-2' });
      User.findByIdAndUpdate.mockResolvedValue({});

      const res = await request(app)
        .put('/api/users/user-2/password')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ newPassword: 'newpass123' });

      expect(res.status).toBe(200);
    });

    it('should reject short new password', async () => {
      const res = await request(app)
        .put('/api/users/user-2/password')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ currentPassword: 'old', newPassword: '123' });

      expect(res.status).toBe(400);
    });
  });
});
