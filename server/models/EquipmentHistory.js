const mongoose = require('mongoose');

const equipmentHistorySchema = new mongoose.Schema({
  equipment_id: { type: mongoose.Schema.Types.ObjectId, ref: 'Equipment', required: true },
  action: { type: String, enum: ['assigned', 'returned'], required: true },
  user_id: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
  performed_by: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
}, { timestamps: true });

module.exports = mongoose.model('EquipmentHistory', equipmentHistorySchema);
