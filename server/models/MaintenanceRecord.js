const mongoose = require('mongoose');

const maintenanceRecordSchema = new mongoose.Schema({
  equipment_id: { type: mongoose.Schema.Types.ObjectId, ref: 'Equipment', required: true },
  description: { type: String, required: true },
  cost: { type: Number, default: null },
  performed_by: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
  date: { type: Date, default: Date.now },
}, { timestamps: true });

maintenanceRecordSchema.index({ equipment_id: 1, date: -1 });

module.exports = mongoose.model('MaintenanceRecord', maintenanceRecordSchema);
