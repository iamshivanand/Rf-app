const express = require('express');
const bcrypt = require('bcryptjs');
const User = require('../models/User');
const { authenticate, authorize } = require('../middleware/auth');
const { asyncHandler, NotFoundError, ValidationError, ForbiddenError } = require('../utils/errors');

const router = express.Router();

router.get('/', authenticate, authorize('admin', 'task_assigner'), asyncHandler(async (req, res) => {
  const filter = {};

  if (req.user.role === 'admin') {
    if (req.query.role) filter.role = req.query.role;
  } else {
    filter.role = 'worker';
  }

  const users = await User.find(filter)
    .select('name email role is_active createdAt updatedAt')
    .sort({ createdAt: -1 });
  res.json(users);
}));

router.get('/:id', authenticate, authorize('admin'), asyncHandler(async (req, res) => {
  const user = await User.findById(req.params.id).select('name email role is_active createdAt updatedAt');
  if (!user) throw new NotFoundError('User not found');
  res.json(user);
}));

router.put('/:id', authenticate, authorize('admin'), asyncHandler(async (req, res) => {
  const { name, email, role, is_active } = req.body;

  if (req.user.id === req.params.id && role && role !== req.user.role) {
    throw new ValidationError('Cannot change your own role');
  }

  const user = await User.findById(req.params.id);
  if (!user) throw new NotFoundError('User not found');

  const updates = {};
  if (name !== undefined) updates.name = name;
  if (email !== undefined) updates.email = email;
  if (role !== undefined) updates.role = role;
  if (is_active !== undefined) updates.is_active = is_active;

  if (Object.keys(updates).length === 0) {
    throw new ValidationError('No fields to update');
  }

  if (email !== undefined) {
    const existing = await User.findOne({ email: email.toLowerCase().trim(), _id: { $ne: req.params.id } });
    if (existing) throw new ValidationError('Email already in use');
  }

  await User.findByIdAndUpdate(req.params.id, updates);
  res.json({ message: 'User updated successfully' });
}));

router.put('/:id/password', authenticate, asyncHandler(async (req, res) => {
  const userId = req.params.id;
  if (req.user.id !== userId && req.user.role !== 'admin') {
    throw new ForbiddenError('Not authorized');
  }

  const { currentPassword, newPassword } = req.body;
  if (!newPassword) {
    throw new ValidationError('New password is required');
  }
  if (newPassword.length < 6) {
    throw new ValidationError('Password must be at least 6 characters');
  }

  const user = await User.findById(userId);
  if (!user) throw new NotFoundError('User not found');

  if (req.user.role !== 'admin') {
    if (!currentPassword) {
      throw new ValidationError('Current password is required');
    }
    const isMatch = await bcrypt.compare(currentPassword, user.password);
    if (!isMatch) throw new ValidationError('Current password is incorrect');
  }

  const hashedPassword = await bcrypt.hash(newPassword, 10);
  await User.findByIdAndUpdate(userId, { password: hashedPassword });
  res.json({ message: 'Password updated successfully' });
}));

router.delete('/:id', authenticate, authorize('admin'), asyncHandler(async (req, res) => {
  if (req.user.id === req.params.id) {
    throw new ValidationError('Cannot delete yourself');
  }

  const user = await User.findById(req.params.id);
  if (!user) throw new NotFoundError('User not found');

  await User.findByIdAndDelete(req.params.id);
  res.json({ message: 'User deleted successfully' });
}));

router.use((err, req, res, next) => {
  const statusCode = err.statusCode || (err.code === 11000 ? 400 : 500);
  let message = err.message || 'Internal server error';
  if (err.code === 11000) {
    message = 'Email already in use';
  }
  res.status(statusCode).json({ error: message });
});

module.exports = router;

