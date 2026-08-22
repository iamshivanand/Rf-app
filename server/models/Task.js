const mongoose = require('mongoose');

const taskAssigneeSchema = new mongoose.Schema({
  task_id: { type: mongoose.Schema.Types.ObjectId, ref: 'Task', required: true },
  user_id: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
}, { timestamps: true });

taskAssigneeSchema.index({ task_id: 1, user_id: 1 }, { unique: true });

const TaskAssignee = mongoose.model('TaskAssignee', taskAssigneeSchema);

const taskSchema = new mongoose.Schema({
  title: { type: String, required: true, trim: true },
  description: { type: String, default: '' },
  status: { type: String, enum: ['pending', 'in_progress', 'completed'], default: 'pending' },
  priority: { type: String, enum: ['low', 'medium', 'high', 'urgent'], default: 'medium' },
  due_date: { type: Date, default: null },
  start_date: { type: Date, default: null },
  assigned_by: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  assigned_to: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  completed_at: { type: Date, default: null },
}, { timestamps: true, toJSON: { virtuals: true }, toObject: { virtuals: true } });

taskSchema.virtual('is_overdue').get(function() {
  return this.due_date && this.status !== 'completed' && new Date() > this.due_date;
});

const Task = mongoose.model('Task', taskSchema);

module.exports = { Task, TaskAssignee };
