const express = require('express');
const Equipment = require('../models/Equipment');
const EquipmentHistory = require('../models/EquipmentHistory');
const MaintenanceRecord = require('../models/MaintenanceRecord');
const equipmentService = require('../services/equipmentService');
const { authenticate, authorize } = require('../middleware/auth');
const { validate } = require('../middleware/validate');
const { createEquipmentSchema, updateEquipmentSchema, assignEquipmentSchema } = require('../schemas/equipmentSchemas');
const { asyncHandler, NotFoundError, ValidationError } = require('../utils/errors');

const router = express.Router();

router.get('/', authenticate, asyncHandler(async (req, res) => {
  const filter = {};

  if (req.query.status) filter.status = req.query.status;
  if (req.query.search) {
    const escaped = req.query.search.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    filter.$or = [
      { name: { $regex: escaped, $options: 'i' } },
      { serial_no: { $regex: escaped, $options: 'i' } },
    ];
  }
  if (req.query.assigned_to) filter.assigned_to = req.query.assigned_to;

  const page = Math.max(1, parseInt(req.query.page) || 1);
  const limit = Math.min(200, Math.max(1, parseInt(req.query.limit) || 50));
  const skip = (page - 1) * limit;

  const [equipment, total] = await Promise.all([
    Equipment.find(filter)
      .populate('assigned_to', 'name')
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(limit),
    Equipment.countDocuments(filter),
  ]);

  res.json({ data: equipment, total, page, limit });
}));

router.post('/', authenticate, authorize('admin', 'task_assigner'), validate({ body: createEquipmentSchema }), asyncHandler(async (req, res) => {
  const { name, description, serial_no, condition } = req.body;

  const equipment = await Equipment.create({
    name,
    description,
    serial_no,
    condition: condition || 'good',
    created_by: req.user.id,
  });

  res.status(201).json({ message: 'Equipment added successfully', id: equipment._id });
}));

router.put('/:id', authenticate, authorize('admin', 'task_assigner'), validate({ body: updateEquipmentSchema }), asyncHandler(async (req, res) => {
  const { name, description, serial_no, condition, status } = req.body;
  const equipment = await Equipment.findById(req.params.id);
  if (!equipment) throw new NotFoundError('Equipment not found');

  const updates = {};
  if (name !== undefined) updates.name = name;
  if (description !== undefined) updates.description = description;
  if (serial_no !== undefined) updates.serial_no = serial_no;
  if (condition !== undefined) updates.condition = condition;
  if (status !== undefined) updates.status = status;

  if (Object.keys(updates).length === 0) {
    throw new ValidationError('No fields to update');
  }

  await Equipment.findByIdAndUpdate(req.params.id, updates);
  res.json({ message: 'Equipment updated successfully' });
}));

router.put('/:id/assign', authenticate, authorize('admin', 'task_assigner'), validate({ body: assignEquipmentSchema }), asyncHandler(async (req, res) => {
  const { assigned_to, expected_return_date } = req.body;
  await equipmentService.assignEquipment(req.params.id, assigned_to, expected_return_date, req.user.id);
  res.json({ message: 'Equipment assigned successfully' });
}));

router.put('/:id/return', authenticate, authorize('admin', 'task_assigner'), asyncHandler(async (req, res) => {
  await equipmentService.returnEquipment(req.params.id, req.user.id);
  res.json({ message: 'Equipment returned successfully' });
}));

router.get('/:id/history', authenticate, asyncHandler(async (req, res) => {
  const history = await EquipmentHistory.find({ equipment_id: req.params.id })
    .populate('user_id', 'name')
    .populate('performed_by', 'name')
    .sort({ createdAt: -1 });
  res.json(history);
}));

router.delete('/:id', authenticate, authorize('admin'), asyncHandler(async (req, res) => {
  const equipment = await Equipment.findById(req.params.id);
  if (!equipment) throw new NotFoundError('Equipment not found');

  await Equipment.findByIdAndUpdate(req.params.id, { status: 'retired' });
  res.json({ message: 'Equipment retired successfully' });
}));

router.get('/:id/maintenance', authenticate, asyncHandler(async (req, res) => {
  const records = await MaintenanceRecord.find({ equipment_id: req.params.id })
    .populate('performed_by', 'name')
    .sort({ date: -1 });
  res.json({ data: records });
}));

router.post('/:id/maintenance', authenticate, authorize('admin', 'task_assigner'), asyncHandler(async (req, res) => {
  const { description, cost, performed_by, date } = req.body;
  if (!description) {
    throw new ValidationError('Description is required');
  }

  const equipment = await Equipment.findById(req.params.id);
  if (!equipment) throw new NotFoundError('Equipment not found');

  const record = await MaintenanceRecord.create({
    equipment_id: req.params.id,
    description,
    cost: cost || null,
    performed_by: performed_by || req.user.id,
    date: date || new Date(),
  });

  await Equipment.findByIdAndUpdate(req.params.id, { status: 'under_maintenance' });

  res.status(201).json({ message: 'Maintenance record created', id: record._id });
}));

router.use((err, req, res, next) => {
  const statusCode = err.statusCode || (err.name === 'ZodError' || err.code === 11000 ? 400 : 500);
  let message = err.message || 'Internal server error';
  if (err.name === 'ZodError') {
    const messages = (err.errors || []).map(e => e.message);
    message = messages[0] || 'Validation failed';
  } else if (err.code === 11000) {
    message = 'Serial number already exists';
  }
  res.status(statusCode).json({ error: message });
});

module.exports = router;
