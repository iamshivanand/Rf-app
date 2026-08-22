const { z } = require('zod');

const createUserSchema = z.object({
  name: z.string({ required_error: 'Name is required' }).trim().min(1, 'Name is required'),
  email: z.string({ required_error: 'Email is required' }).trim().email('Invalid email format'),
  password: z.string({ required_error: 'Password is required' }).min(6, 'Password must be at least 6 characters'),
  role: z.enum(['admin', 'task_assigner', 'worker']).optional().default('worker'),
});

const updateUserSchema = z.object({
  name: z.string().trim().min(1).optional(),
  email: z.string().trim().email('Invalid email format').optional(),
  role: z.enum(['admin', 'task_assigner', 'worker']).optional(),
  is_active: z.boolean().optional(),
});

module.exports = {
  createUserSchema,
  updateUserSchema,
};
