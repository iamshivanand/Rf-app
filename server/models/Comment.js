const mongoose = require('mongoose');

const commentSchema = new mongoose.Schema({
  task_id: { type: mongoose.Schema.Types.ObjectId, ref: 'Task', required: true },
  content: { type: String, required: true, trim: true },
  created_by: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
}, { timestamps: true });

commentSchema.index({ task_id: 1, createdAt: -1 });

module.exports = mongoose.model('Comment', commentSchema);
