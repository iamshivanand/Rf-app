const { z } = require('zod');

const registerSchema = z.object({
  name: z.string({ required_error: 'Name is required' }).trim().min(1, 'Name is required'),
  email: z.string({ required_error: 'Email is required' }).trim().email('Invalid email format'),
  password: z.string({ required_error: 'Password is required' }).min(6, 'Password must be at least 6 characters'),
  role: z.enum(['admin', 'task_assigner', 'worker']).optional().default('worker'),
});

const loginSchema = z.object({
  email: z.string({ required_error: 'Email and password are required' }).trim().min(1, 'Email and password are required'),
  password: z.string({ required_error: 'Email and password are required' }).min(1, 'Email and password are required'),
});

const resetPasswordSchema = z.object({
  token: z.string({ required_error: 'Token and password are required' }).min(1, 'Token and password are required'),
  password: z.string({ required_error: 'Token and password are required' }).min(6, 'Password must be at least 6 characters'),
});

const forgotPasswordSchema = z.object({
  email: z.string({ required_error: 'Email is required' }).trim().email('Invalid email format'),
});

module.exports = {
  registerSchema,
  loginSchema,
  resetPasswordSchema,
  forgotPasswordSchema,
};
