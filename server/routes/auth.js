const express = require('express');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const User = require('../models/User');
const { authenticate } = require('../middleware/auth');
const { asyncHandler, ValidationError, UnauthorizedError, ForbiddenError, NotFoundError } = require('../utils/errors');

const router = express.Router();

const JWT_SECRET = process.env.JWT_SECRET;
const JWT_EXPIRES_IN = process.env.JWT_EXPIRES_IN || '7d';

const generateToken = (user) => {
  return jwt.sign(
    { id: user._id, name: user.name, email: user.email, role: user.role },
    JWT_SECRET,
    { expiresIn: JWT_EXPIRES_IN }
  );
};

const validateEmail = (email) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);

const validatePassword = (password) => {
  if (password.length < 6) return 'Password must be at least 6 characters';
  return null;
};

router.post('/register', asyncHandler(async (req, res) => {
  const { name, email, password, role } = req.body;

  const errors = [];
  if (!name || !name.trim()) errors.push('Name is required');
  if (!email) errors.push('Email is required');
  else if (!validateEmail(email)) errors.push('Invalid email format');
  if (!password) errors.push('Password is required');
  else {
    const pwdError = validatePassword(password);
    if (pwdError) errors.push(pwdError);
  }
  if (errors.length > 0) {
    throw new ValidationError(errors.join('. '));
  }

  const validRoles = ['task_assigner', 'worker'];
  const userRole = role && validRoles.includes(role) ? role : 'worker';

  const existing = await User.findOne({ email: email.toLowerCase().trim() });
  if (existing) {
    throw new ValidationError('Email already registered');
  }

  const hashedPassword = await bcrypt.hash(password, 10);
  const user = await User.create({
    name: name.trim(),
    email: email.toLowerCase().trim(),
    password: hashedPassword,
    role: userRole,
  });

  const token = generateToken(user);
  res.status(201).json({
    message: 'User registered successfully',
    token,
    user: { id: user._id, name: user.name, email: user.email, role: user.role },
  });
}));

router.post('/login', asyncHandler(async (req, res) => {
  const { email, password } = req.body;
  if (!email || !password) {
    throw new ValidationError('Email and password are required');
  }

  const user = await User.findOne({ email: email.toLowerCase().trim() });
  if (!user) {
    throw new UnauthorizedError('Invalid email or password');
  }

  if (!user.is_active) {
    throw new ForbiddenError('Account is deactivated. Contact admin.');
  }

  const isMatch = await bcrypt.compare(password, user.password);
  if (!isMatch) {
    throw new UnauthorizedError('Invalid email or password');
  }

  const token = generateToken(user);
  res.json({
    message: 'Login successful',
    token,
    user: { id: user._id, name: user.name, email: user.email, role: user.role },
  });
}));

router.post('/refresh', authenticate, asyncHandler(async (req, res) => {
  const user = await User.findById(req.user.id);
  if (!user) throw new NotFoundError('User not found');
  if (!user.is_active) throw new ForbiddenError('Account deactivated');

  const token = generateToken(user);
  res.json({ token });
}));

router.post('/forgot-password', asyncHandler(async (req, res) => {
  const { email } = req.body;
  if (!email) throw new ValidationError('Email is required');

  const user = await User.findOne({ email: email.toLowerCase().trim() });
  if (user) {
    jwt.sign({ id: user._id, purpose: 'reset' }, JWT_SECRET, { expiresIn: '1h' });
  }

  res.json({ message: 'If the email exists, a reset link has been sent.' });
}));

router.post('/reset-password', asyncHandler(async (req, res) => {
  const { token, password } = req.body;
  if (!token || !password) throw new ValidationError('Token and password are required');

  const pwdError = validatePassword(password);
  if (pwdError) throw new ValidationError(pwdError);

  let decoded;
  try {
    decoded = jwt.verify(token, JWT_SECRET);
  } catch {
    throw new ValidationError('Invalid or expired token');
  }

  if (decoded.purpose !== 'reset') throw new ValidationError('Invalid token purpose');

  const hashedPassword = await bcrypt.hash(password, 10);
  await User.findByIdAndUpdate(decoded.id, { password: hashedPassword });

  res.json({ message: 'Password reset successfully' });
}));

router.post('/logout', authenticate, (req, res) => {
  res.json({ message: 'Logged out successfully' });
});

router.post('/verify-email', asyncHandler(async (req, res) => {
  const { token } = req.body;
  if (!token) throw new ValidationError('Token is required');

  let decoded;
  try {
    decoded = jwt.verify(token, JWT_SECRET);
  } catch {
    throw new ValidationError('Invalid or expired token');
  }

  if (decoded.purpose !== 'email_verify') throw new ValidationError('Invalid token purpose');

  await User.findByIdAndUpdate(decoded.id, { is_email_verified: true });
  res.json({ message: 'Email verified successfully' });
}));

router.post('/send-verification', authenticate, (req, res) => {
  const verifyToken = jwt.sign({ id: req.user.id, purpose: 'email_verify' }, JWT_SECRET, { expiresIn: '24h' });
  res.json({ message: 'Verification email sent', token: verifyToken });
});

router.use((err, req, res, next) => {
  const statusCode = err.statusCode || (err.code === 11000 ? 400 : 500);
  let message = err.message || 'Internal server error';
  if (err.code === 11000) {
    message = 'Email already registered';
  }
  res.status(statusCode).json({ error: message });
});

module.exports = router;

