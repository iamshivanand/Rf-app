const mongoose = require('mongoose');

const equipmentSchema = new mongoose.Schema({
  name: { type: String, required: true, trim: true },
  description: { type: String, default: '' },
  serial_no: { type: String, required: true, unique: true, trim: true },
  status: { type: String, enum: ['available', 'assigned', 'under_maintenance', 'retired'], default: 'available' },
  condition: { type: String, enum: ['good', 'fair', 'damaged'], default: 'good' },
  assigned_to: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
  assigned_date: { type: Date, default: null },
  returned_date: { type: Date, default: null },
  expected_return_date: { type: Date, default: null },
  created_by: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
}, { timestamps: true });

module.exports = mongoose.model('Equipment', equipmentSchema);
