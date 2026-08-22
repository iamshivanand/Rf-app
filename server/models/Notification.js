const mongoose = require('mongoose');

const notificationSchema = new mongoose.Schema({
  user_id: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  type: { type: String, enum: [
    'task_assigned', 'task_due_soon', 'task_overdue', 'task_completed',
    'equipment_assigned', 'equipment_due_for_return', 'equipment_maintenance_due',
    'comment_added', 'attachment_added'
  ], required: true },
  title: { type: String, required: true },
  message: { type: String, default: '' },
  reference_type: { type: String, enum: ['task', 'equipment'], default: null },
  reference_id: { type: mongoose.Schema.Types.ObjectId, default: null },
  is_read: { type: Boolean, default: false },
}, { timestamps: true });

notificationSchema.index({ user_id: 1, createdAt: -1 });

module.exports = mongoose.model('Notification', notificationSchema);
