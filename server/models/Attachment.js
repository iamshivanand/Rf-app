const mongoose = require('mongoose');

const attachmentSchema = new mongoose.Schema({
  file_name: { type: String, required: true },
  file_type: { type: String, required: true },
  file_url: { type: String, default: '' },
  file_size: { type: Number, default: 0 },
  context_type: { type: String, enum: ['task', 'equipment', 'user'], required: true },
  context_id: { type: mongoose.Schema.Types.ObjectId, required: true },
  uploaded_by: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  upload_completed: { type: Boolean, default: false },
}, { timestamps: true });

module.exports = mongoose.model('Attachment', attachmentSchema);
