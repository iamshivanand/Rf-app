const request = require('supertest');
const express = require('express');
const jwt = require('jsonwebtoken');
const bcrypt = require('bcryptjs');

process.env.JWT_SECRET = 'test_secret';
process.env.JWT_EXPIRES_IN = '1h';

const mockUser = {
  _id: 'user-id-1', name: 'Test User', email: 'test@test.com',
  role: 'worker', is_active: true,
  save: jest.fn(),
};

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
const authRoutes = require('../routes/auth');

const app = express();
app.use(express.json());
app.use('/api/auth', authRoutes);

describe('Auth Routes', () => {
  beforeEach(() => { jest.clearAllMocks(); });

  describe('POST /api/auth/register', () => {
    it('should register a new user successfully', async () => {
      User.findOne.mockResolvedValue(null);
      User.create.mockResolvedValue(mockUser);

      const res = await request(app)
        .post('/api/auth/register')
        .send({ name: 'Test User', email: 'test@test.com', password: 'password123' });

      expect(res.status).toBe(201);
      expect(res.body.user.name).toBe('Test User');
      expect(res.body.user.role).toBe('worker');
      expect(res.body.token).toBeDefined();
    });

    it('should not register with existing email', async () => {
      User.findOne.mockResolvedValue(mockUser);

      const res = await request(app)
        .post('/api/auth/register')
        .send({ name: 'Test', email: 'existing@test.com', password: 'password123' });

      expect(res.status).toBe(400);
      expect(res.body.error).toContain('already registered');
    });

    it('should not register with invalid email', async () => {
      const res = await request(app)
        .post('/api/auth/register')
        .send({ name: 'Test', email: 'invalid', password: 'password123' });

      expect(res.status).toBe(400);
    });

    it('should not register with short password', async () => {
      const res = await request(app)
        .post('/api/auth/register')
        .send({ name: 'Test', email: 'test@test.com', password: '12345' });

      expect(res.status).toBe(400);
    });

    it('should force worker role when admin selected (public reg)', async () => {
      User.findOne.mockResolvedValue(null);
      User.create.mockResolvedValue({ ...mockUser, role: 'worker' });

      const res = await request(app)
        .post('/api/auth/register')
        .send({ name: 'Test', email: 'test@test.com', password: 'password123', role: 'admin' });

      expect(res.status).toBe(201);
      expect(res.body.user.role).toBe('worker');
    });
  });

  describe('POST /api/auth/login', () => {
    it('should login successfully with valid credentials', async () => {
      const hashedPwd = bcrypt.hashSync('password123', 10);
      User.findOne.mockResolvedValue({ ...mockUser, password: hashedPwd });

      const res = await request(app)
        .post('/api/auth/login')
        .send({ email: 'test@test.com', password: 'password123' });

      expect(res.status).toBe(200);
      expect(res.body.token).toBeDefined();
      expect(res.body.user.email).toBe('test@test.com');
    });

    it('should reject invalid credentials', async () => {
      User.findOne.mockResolvedValue(null);

      const res = await request(app)
        .post('/api/auth/login')
        .send({ email: 'no@user.com', password: 'wrong' });

      expect(res.status).toBe(401);
    });

    it('should reject inactive account', async () => {
      User.findOne.mockResolvedValue({ ...mockUser, is_active: false, password: 'hash' });

      const res = await request(app)
        .post('/api/auth/login')
        .send({ email: 'test@test.com', password: 'password123' });

      expect(res.status).toBe(403);
      expect(res.body.error).toContain('deactivated');
    });
  });

  describe('POST /api/auth/refresh', () => {
    it('should refresh token for valid user', async () => {
      const token = jwt.sign({ id: 'user-id-1', name: 'Test', email: 'test@test.com', role: 'worker' }, 'test_secret', { expiresIn: '1h' });
      User.findById.mockResolvedValue(mockUser);

      const res = await request(app)
        .post('/api/auth/refresh')
        .set('Authorization', `Bearer ${token}`);

      expect(res.status).toBe(200);
      expect(res.body.token).toBeDefined();
    });
  });

  describe('POST /api/auth/forgot-password', () => {
    it('should return success even if email not found', async () => {
      User.findOne.mockResolvedValue(null);

      const res = await request(app)
        .post('/api/auth/forgot-password')
        .send({ email: 'no@user.com' });

      expect(res.status).toBe(200);
    });

    it('should return 400 if email missing', async () => {
      const res = await request(app)
        .post('/api/auth/forgot-password')
        .send({});

      expect(res.status).toBe(400);
    });
  });

  describe('POST /api/auth/reset-password', () => {
    it('should reset password with valid token', async () => {
      const resetToken = jwt.sign({ id: 'user-id-1', purpose: 'reset' }, 'test_secret', { expiresIn: '1h' });
      User.findByIdAndUpdate.mockResolvedValue(mockUser);

      const res = await request(app)
        .post('/api/auth/reset-password')
        .send({ token: resetToken, password: 'newpassword123' });

      expect(res.status).toBe(200);
    });

    it('should reject short password', async () => {
      const res = await request(app)
        .post('/api/auth/reset-password')
        .send({ token: 'some-token', password: '123' });

      expect(res.status).toBe(400);
    });
  });
});
