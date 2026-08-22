const { z } = require('zod');

const createEquipmentSchema = z.object({
  name: z.string({ required_error: 'Name and serial number are required' }).trim().min(1, 'Name and serial number are required'),
  serial_no: z.string({ required_error: 'Name and serial number are required' }).trim().min(1, 'Name and serial number are required'),
  description: z.string().optional().default(''),
  condition: z.enum(['good', 'fair', 'damaged']).optional().default('good'),
});

const updateEquipmentSchema = z.object({
  name: z.string().trim().min(1).optional(),
  description: z.string().optional(),
  serial_no: z.string().trim().min(1).optional(),
  condition: z.enum(['good', 'fair', 'damaged']).optional(),
  status: z.enum(['available', 'assigned', 'maintenance', 'retired']).optional(),
});

const assignEquipmentSchema = z.object({
  assigned_to: z.string({ required_error: 'assigned_to is required' }).min(1, 'assigned_to is required'),
  expected_return_date: z.string().optional().nullable(),
});

const maintenanceRecordSchema = z.object({
  action: z.string({ required_error: 'Action is required' }).trim().min(1, 'Action is required'),
  notes: z.string().optional().default(''),
  cost: z.number().optional().default(0),
});

module.exports = {
  createEquipmentSchema,
  updateEquipmentSchema,
  assignEquipmentSchema,
  maintenanceRecordSchema,
};
