const mongoose = require('mongoose');

const activityLogSchema = new mongoose.Schema({
  reference_type: { type: String, enum: ['task', 'equipment', 'user'], required: true },
  reference_id: { type: mongoose.Schema.Types.ObjectId, required: true },
  action: { type: String, required: true },
  description: { type: String, default: '' },
  performed_by: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
}, { timestamps: true });

activityLogSchema.index({ reference_type: 1, reference_id: 1, createdAt: -1 });

module.exports = mongoose.model('ActivityLog', activityLogSchema);
