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

jest.mock('../models/Task', () => ({
  Task: {
    findOne: jest.fn(),
    findById: jest.fn(),
    create: jest.fn(),
    findByIdAndUpdate: jest.fn(),
    findOneAndUpdate: jest.fn(),
    findByIdAndDelete: jest.fn(),
    find: jest.fn(),
    countDocuments: jest.fn(),
  },
  TaskAssignee: {
    find: jest.fn(),
    create: jest.fn(),
    findOneAndDelete: jest.fn(),
  },
}));

jest.mock('../models/User', () => ({
  findOne: jest.fn(),
}));

jest.mock('../models/Comment', () => ({
  find: jest.fn(),
  create: jest.fn(),
  countDocuments: jest.fn(),
}));

jest.mock('../models/ActivityLog', () => ({
  find: jest.fn(),
  countDocuments: jest.fn(),
}));

jest.mock('../models/Notification', () => ({
  create: jest.fn(),
  find: jest.fn(),
  findOneAndUpdate: jest.fn(),
  updateMany: jest.fn(),
  countDocuments: jest.fn(),
}));

const { Task } = require('../models/Task');
const User = require('../models/User');
const taskRoutes = require('../routes/tasks');

const app = express();
app.use(express.json());
app.use('/api/tasks', taskRoutes);

const adminToken = jwt.sign({ id: 'admin-1', name: 'Admin', email: 'admin@test.com', role: 'admin' }, 'test_secret');
const assignerToken = jwt.sign({ id: 'assigner-1', name: 'Assigner', email: 'assigner@test.com', role: 'task_assigner' }, 'test_secret');
const workerToken = jwt.sign({ id: 'worker-1', name: 'Worker', email: 'worker@test.com', role: 'worker' }, 'test_secret');

describe('Tasks Routes', () => {
  beforeEach(() => { jest.clearAllMocks(); });

  describe('GET /api/tasks', () => {
    it('should list tasks for admin', async () => {
      Task.countDocuments.mockResolvedValue(1);
      Task.find.mockReturnValue({
        populate: jest.fn().mockReturnValue({
          populate: jest.fn().mockReturnValue({
            sort: jest.fn().mockReturnValue({
              skip: jest.fn().mockReturnValue({
                limit: jest.fn().mockResolvedValue([{ id: 'task-1', title: 'Test Task', status: 'pending' }]),
              }),
            }),
          }),
        }),
      });

      const res = await request(app)
        .get('/api/tasks')
        .set('Authorization', `Bearer ${adminToken}`);

      expect(res.status).toBe(200);
      expect(res.body.data).toHaveLength(1);
    });

    it('should filter tasks for worker', async () => {
      Task.countDocuments.mockResolvedValue(1);
      Task.find.mockReturnValue({
        populate: jest.fn().mockReturnValue({
          populate: jest.fn().mockReturnValue({
            sort: jest.fn().mockReturnValue({
              skip: jest.fn().mockReturnValue({
                limit: jest.fn().mockResolvedValue([{ id: 'task-1', title: 'My Task', assigned_to: 'worker-1' }]),
              }),
            }),
          }),
        }),
      });

      const res = await request(app)
        .get('/api/tasks')
        .set('Authorization', `Bearer ${workerToken}`);

      expect(res.status).toBe(200);
      expect(Task.find.mock.calls[0][0].assigned_to).toBe('worker-1');
    });
  });

  describe('POST /api/tasks', () => {
    it('should create task for admin', async () => {
      User.findOne.mockResolvedValue({ _id: 'worker-1', role: 'worker' });
      Task.create.mockResolvedValue({ _id: 'new-task' });

      const res = await request(app)
        .post('/api/tasks')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ title: 'New Task', assigned_to: 'worker-1' });

      expect(res.status).toBe(201);
    });

    it('should reject creating task for non-worker', async () => {
      User.findOne.mockResolvedValue(null);

      const res = await request(app)
        .post('/api/tasks')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ title: 'Bad Task', assigned_to: 'admin-1' });

      expect(res.status).toBe(400);
      expect(res.body.error).toContain('worker');
    });

    it('should reject worker from creating task', async () => {
      const res = await request(app)
        .post('/api/tasks')
        .set('Authorization', `Bearer ${workerToken}`)
        .send({ title: 'Task', assigned_to: 'worker-1' });

      expect(res.status).toBe(403);
    });
  });

  describe('PUT /api/tasks/:id', () => {
    it('should update task', async () => {
      Task.findById.mockResolvedValue({ _id: 'task-1', status: 'pending' });
      Task.findByIdAndUpdate.mockResolvedValue({});

      const res = await request(app)
        .put('/api/tasks/task-1')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ title: 'Updated Title' });

      expect(res.status).toBe(200);
    });

    it('should reject editing completed task', async () => {
      Task.findById.mockResolvedValue({ _id: 'task-1', status: 'completed' });

      const res = await request(app)
        .put('/api/tasks/task-1')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ title: 'Updated' });

      expect(res.status).toBe(400);
    });
  });

  describe('PUT /api/tasks/:id/status', () => {
    it('should update task status', async () => {
      Task.findById.mockResolvedValue({ _id: 'task-1', status: 'pending', assigned_to: 'worker-1' });
      Task.findOneAndUpdate.mockResolvedValue({ _id: 'task-1', status: 'in_progress' });

      const res = await request(app)
        .put('/api/tasks/task-1/status')
        .set('Authorization', `Bearer ${workerToken}`)
        .send({ status: 'in_progress' });

      expect(res.status).toBe(200);
    });

    it('should reject worker updating anothers task', async () => {
      Task.findById.mockResolvedValue({ _id: 'task-1', status: 'pending', assigned_to: 'other-worker' });

      const res = await request(app)
        .put('/api/tasks/task-1/status')
        .set('Authorization', `Bearer ${workerToken}`)
        .send({ status: 'in_progress' });

      expect(res.status).toBe(403);
    });

    it('should reject invalid status', async () => {
      const res = await request(app)
        .put('/api/tasks/task-1/status')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ status: 'invalid' });

      expect(res.status).toBe(400);
    });
  });

  describe('DELETE /api/tasks/:id', () => {
    it('should delete task', async () => {
      Task.findById.mockResolvedValue({ _id: 'task-1', assigned_by: 'assigner-1' });
      Task.findByIdAndDelete.mockResolvedValue({});

      const res = await request(app)
        .delete('/api/tasks/task-1')
        .set('Authorization', `Bearer ${assignerToken}`);

      expect(res.status).toBe(200);
    });

    it('should reject assigner deleting anothers task', async () => {
      Task.findById.mockResolvedValue({ _id: 'task-1', assigned_by: 'other-assigner' });

      const res = await request(app)
        .delete('/api/tasks/task-1')
        .set('Authorization', `Bearer ${assignerToken}`);

      expect(res.status).toBe(403);
    });
  });
});
