const Task = require('../models/Task');
const User = require('../models/User');
const Equipment = require('../models/Equipment');
const ActivityLog = require('../models/ActivityLog');
const Comment = require('../models/Comment');
const { ValidationError, NotFoundError, ForbiddenError, ConflictError } = require('../utils/errors');

class TaskService {
  async createTask({ title, description, assigned_to, equipment_id, priority, due_date, created_by }) {
    const user = await User.findById(assigned_to);
    if (!user) {
      throw new ValidationError('Assigned user not found');
    }
    if (!user.is_active) {
      throw new ValidationError('Cannot assign task to a deactivated user');
    }

    if (equipment_id) {
      const equipment = await Equipment.findById(equipment_id);
      if (!equipment) {
        throw new ValidationError('Equipment not found');
      }
    }

    const task = await Task.create({
      title,
      description: description || '',
      assigned_to,
      created_by,
      equipment_id: equipment_id || undefined,
      priority: priority || 'medium',
      due_date: due_date || undefined,
    });

    await ActivityLog.create({
      action: 'task_created',
      entity_type: 'task',
      entity_id: task._id,
      user_id: created_by,
      details: { title, assigned_to },
    });

    return task;
  }

  async updateTaskStatus(taskId, newStatus, user) {
    const task = await Task.findById(taskId);
    if (!task) {
      throw new NotFoundError('Task not found');
    }

    if (user.role === 'worker' && task.assigned_to.toString() !== user.id) {
      throw new ForbiddenError('You can only update your own assigned tasks');
    }

    const updates = { status: newStatus };
    if (newStatus === 'completed') {
      updates.completed_at = new Date();
    } else {
      updates.completed_at = null;
    }

    // Atomic update with version match if present, else standard atomic update
    const query = { _id: taskId };
    if (task.__v !== undefined) query.__v = task.__v;

    const updated = await Task.findOneAndUpdate(
      query,
      { ...updates, $inc: { __v: 1 } },
      { returnDocument: 'after' }
    );

    if (!updated) {
      const exists = await Task.findById(taskId);
      if (!exists) throw new NotFoundError('Task not found');
      throw new ConflictError('Task was updated concurrently by another operation');
    }

    await ActivityLog.create({
      action: 'task_status_updated',
      entity_type: 'task',
      entity_id: taskId,
      user_id: user.id,
      details: { from: task.status, to: newStatus },
    });

    return updated;
  }

  async addComment(taskId, user, text) {
    const task = await Task.findById(taskId);
    if (!task) {
      throw new NotFoundError('Task not found');
    }

    if (user.role === 'worker' && task.assigned_to.toString() !== user.id) {
      throw new ForbiddenError('You can only comment on your own tasks');
    }

    const comment = await Comment.create({
      task_id: taskId,
      user_id: user.id,
      text,
    });

    return comment;
  }
}

module.exports = new TaskService();
