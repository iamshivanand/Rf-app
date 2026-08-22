const express = require('express');
const { Task, TaskAssignee } = require('../models/Task');
const User = require('../models/User');
const Comment = require('../models/Comment');
const ActivityLog = require('../models/ActivityLog');
const Notification = require('../models/Notification');
const { authenticate, authorize } = require('../middleware/auth');
const { asyncHandler, NotFoundError, ValidationError, ForbiddenError, ConflictError } = require('../utils/errors');

const router = express.Router();

router.get('/', authenticate, asyncHandler(async (req, res) => {
  const filter = {};
  if (req.user.role === 'worker') {
    filter.assigned_to = req.user.id;
  } else if (req.user.role === 'task_assigner') {
    filter.assigned_by = req.user.id;
  }
  if (req.query.status) filter.status = req.query.status;
  if (req.query.assigned_to) filter.assigned_to = req.query.assigned_to;

  const page = Math.max(1, parseInt(req.query.page) || 1);
  const limit = Math.min(200, Math.max(1, parseInt(req.query.limit) || 50));
  const skip = (page - 1) * limit;

  const [tasks, total] = await Promise.all([
    Task.find(filter)
      .populate('assigned_by', 'name')
      .populate('assigned_to', 'name')
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(limit),
    Task.countDocuments(filter),
  ]);

  const now = new Date();
  const tasksWithOverdue = tasks.map(t => {
    const obj = typeof t.toJSON === 'function' ? t.toJSON() : { ...t };
    if (t.due_date && t.status !== 'completed' && now > t.due_date) {
      obj.is_overdue = true;
    }
    return obj;
  });

  res.json({ data: tasksWithOverdue, total, page, limit });
}));

router.post('/', authenticate, authorize('admin', 'task_assigner'), asyncHandler(async (req, res) => {
  const { title, description, assigned_to, priority, due_date, start_date } = req.body;
  if (!title || !assigned_to) {
    throw new ValidationError('Title and assigned_to are required');
  }

  const worker = await User.findOne({ _id: assigned_to, role: 'worker' });
  if (!worker) {
    throw new ValidationError('Task can only be assigned to a worker');
  }

  const validPriorities = ['low', 'medium', 'high', 'urgent'];
  const taskPriority = priority && validPriorities.includes(priority) ? priority : 'medium';

  const task = await Task.create({
    title,
    description,
    assigned_by: req.user.id,
    assigned_to,
    priority: taskPriority,
    due_date: due_date || undefined,
    start_date: start_date || undefined,
  });

  await Notification.create({
    user_id: assigned_to,
    type: 'task_assigned',
    title: 'New Task Assigned',
    message: `You have been assigned: ${title}`,
    reference_type: 'task',
    reference_id: task._id,
  });

  res.status(201).json({ message: 'Task created successfully', id: task._id });
}));

router.put('/:id', authenticate, authorize('admin', 'task_assigner'), asyncHandler(async (req, res) => {
  const task = await Task.findById(req.params.id);
  if (!task) throw new NotFoundError('Task not found');
  if (task.status === 'completed') {
    throw new ValidationError('Cannot edit a completed task');
  }

  const { title, description, assigned_to, priority, due_date, start_date } = req.body;
  const updates = {};
  if (title !== undefined) updates.title = title;
  if (description !== undefined) updates.description = description;
  if (priority !== undefined) updates.priority = priority;
  if (due_date !== undefined) updates.due_date = due_date;
  if (start_date !== undefined) updates.start_date = start_date;

  if (assigned_to !== undefined) {
    const worker = await User.findOne({ _id: assigned_to, role: 'worker' });
    if (!worker) throw new ValidationError('Task can only be assigned to a worker');
    updates.assigned_to = assigned_to;
  }

  if (Object.keys(updates).length === 0) {
    throw new ValidationError('No fields to update');
  }

  await Task.findByIdAndUpdate(req.params.id, updates);
  res.json({ message: 'Task updated successfully' });
}));

router.put('/:id/status', authenticate, asyncHandler(async (req, res) => {
  const { status } = req.body;
  const validStatuses = ['pending', 'in_progress', 'completed'];
  if (!validStatuses.includes(status)) {
    throw new ValidationError('Invalid status. Must be: pending, in_progress, or completed');
  }

  const task = await Task.findById(req.params.id);
  if (!task) throw new NotFoundError('Task not found');

  if (req.user.role === 'worker' && task.assigned_to.toString() !== req.user.id) {
    throw new ForbiddenError('You can only update your own tasks');
  }

  if (task.status === 'completed') {
    throw new ValidationError('Task is already completed');
  }

  if (req.user.role === 'worker' && status === 'pending') {
    throw new ValidationError('Cannot revert to pending');
  }

  const updateFields = { status };
  if (status === 'completed') updateFields.completed_at = new Date();

  const updated = await Task.findOneAndUpdate(
    { _id: req.params.id, status: task.status },
    updateFields,
    { returnDocument: 'after' }
  );

  if (!updated) {
    throw new ConflictError('Task was just updated by another user');
  }

  if (status === 'completed') {
    await Notification.create({
      user_id: task.assigned_by,
      type: 'task_completed',
      title: 'Task Completed',
      message: `Task "${task.title}" has been completed`,
      reference_type: 'task',
      reference_id: task._id,
    });
  }

  res.json({ message: 'Task status updated successfully' });
}));

router.delete('/:id', authenticate, authorize('admin', 'task_assigner'), asyncHandler(async (req, res) => {
  const task = await Task.findById(req.params.id);
  if (!task) throw new NotFoundError('Task not found');
  if (req.user.role === 'task_assigner' && task.assigned_by.toString() !== req.user.id) {
    throw new ForbiddenError('You can only delete your own tasks');
  }
  await Task.findByIdAndDelete(req.params.id);
  res.json({ message: 'Task deleted successfully' });
}));

router.get('/:id/comments', authenticate, asyncHandler(async (req, res) => {
  const task = await Task.findById(req.params.id);
  if (!task) throw new NotFoundError('Task not found');

  const page = Math.max(1, parseInt(req.query.page) || 1);
  const limit = Math.min(100, Math.max(1, parseInt(req.query.limit) || 50));
  const skip = (page - 1) * limit;

  const [comments, total] = await Promise.all([
    Comment.find({ task_id: req.params.id })
      .populate('created_by', 'name')
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(limit),
    Comment.countDocuments({ task_id: req.params.id }),
  ]);

  res.json({ data: comments, total, page, limit });
}));

router.post('/:id/comments', authenticate, asyncHandler(async (req, res) => {
  const { content } = req.body;
  if (!content || !content.trim()) {
    throw new ValidationError('Content is required');
  }

  const task = await Task.findById(req.params.id);
  if (!task) throw new NotFoundError('Task not found');

  const comment = await Comment.create({
    task_id: req.params.id,
    content: content.trim(),
    created_by: req.user.id,
  });

  await Notification.create({
    user_id: task.assigned_to.toString() === req.user.id ? task.assigned_by : task.assigned_to,
    type: 'comment_added',
    title: 'New Comment',
    message: `${req.user.name} commented on "${task.title}"`,
    reference_type: 'task',
    reference_id: task._id,
  });

  res.status(201).json({ message: 'Comment added', id: comment._id });
}));

router.get('/:id/activity', authenticate, asyncHandler(async (req, res) => {
  const task = await Task.findById(req.params.id);
  if (!task) throw new NotFoundError('Task not found');

  const page = Math.max(1, parseInt(req.query.page) || 1);
  const limit = Math.min(100, Math.max(1, parseInt(req.query.limit) || 50));
  const skip = (page - 1) * limit;

  const [activities, total] = await Promise.all([
    ActivityLog.find({ reference_type: 'task', reference_id: req.params.id })
      .populate('performed_by', 'name')
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(limit),
    ActivityLog.countDocuments({ reference_type: 'task', reference_id: req.params.id }),
  ]);

  res.json({ data: activities, total, page, limit });
}));

router.get('/:id/assignees', authenticate, asyncHandler(async (req, res) => {
  const assignees = await TaskAssignee.find({ task_id: req.params.id }).populate('user_id', 'name email');
  res.json({ data: assignees.map(a => a.user_id) });
}));

router.post('/:id/assignees', authenticate, authorize('admin', 'task_assigner'), asyncHandler(async (req, res) => {
  const { user_id } = req.body;
  if (!user_id) throw new ValidationError('user_id is required');

  const worker = await User.findOne({ _id: user_id, role: 'worker' });
  if (!worker) throw new ValidationError('User must be a worker');

  const task = await Task.findById(req.params.id);
  if (!task) throw new NotFoundError('Task not found');

  try {
    await TaskAssignee.create({ task_id: req.params.id, user_id });
    res.status(201).json({ message: 'Assignee added' });
  } catch (err) {
    if (err.code === 11000) throw new ValidationError('Worker is already an assignee');
    throw err;
  }
}));

router.delete('/:id/assignees/:userId', authenticate, authorize('admin', 'task_assigner'), asyncHandler(async (req, res) => {
  const result = await TaskAssignee.findOneAndDelete({ task_id: req.params.id, user_id: req.params.userId });
  if (!result) throw new NotFoundError('Assignee not found');
  res.json({ message: 'Assignee removed' });
}));

router.use((err, req, res, next) => {
  const statusCode = err.statusCode || (err.code === 11000 ? 400 : 500);
  const message = err.message || 'Internal server error';
  res.status(statusCode).json({ error: message });
});

module.exports = router;

