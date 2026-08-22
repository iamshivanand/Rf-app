const { z } = require('zod');

const createTaskSchema = z.object({
  title: z.string({ required_error: 'Title and assigned_to are required' }).trim().min(1, 'Title and assigned_to are required'),
  assigned_to: z.string({ required_error: 'Title and assigned_to are required' }).min(1, 'Title and assigned_to are required'),
  description: z.string().optional().default(''),
  equipment_id: z.string().optional().nullable(),
  priority: z.enum(['low', 'medium', 'high']).optional().default('medium'),
  due_date: z.string().optional().nullable(),
});

const updateTaskStatusSchema = z.object({
  status: z.enum(['pending', 'in_progress', 'completed'], {
    errorMap: () => ({ message: 'Invalid status' })
  }),
});

const addCommentSchema = z.object({
  text: z.string({ required_error: 'Comment text is required' }).trim().min(1, 'Comment text is required'),
});

module.exports = {
  createTaskSchema,
  updateTaskStatusSchema,
  addCommentSchema,
};
