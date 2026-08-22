const { mongoose } = require('../config/db');
const Equipment = require('../models/Equipment');
const EquipmentHistory = require('../models/EquipmentHistory');
const MaintenanceRecord = require('../models/MaintenanceRecord');
const User = require('../models/User');
const { ValidationError, NotFoundError, ConflictError } = require('../utils/errors');

class EquipmentService {
  async assignEquipment(equipmentId, assignedToId, expectedReturnDate, performedById) {
    const user = await User.findById(assignedToId);
    if (!user) {
      throw new ValidationError('User not found');
    }

    const updateFields = {
      status: 'assigned',
      assigned_to: assignedToId,
      assigned_date: new Date(),
    };
    if (expectedReturnDate) updateFields.expected_return_date = expectedReturnDate;

    try {
      const session = await mongoose.startSession();
      try {
        session.startTransaction();

        const updated = await Equipment.findOneAndUpdate(
          { _id: equipmentId, status: 'available' },
          updateFields,
          { returnDocument: 'after', session }
        );

        if (!updated) {
          await session.abortTransaction();
          const exists = await Equipment.findById(equipmentId).session(session);
          if (!exists) throw new NotFoundError('Equipment not found');
          throw new ConflictError('Equipment is already assigned');
        }

        await EquipmentHistory.create([{
          equipment_id: updated._id,
          action: 'assigned',
          user_id: assignedToId,
          performed_by: performedById,
        }], { session });

        await session.commitTransaction();
        return updated;
      } catch (txErr) {
        await session.abortTransaction();
        throw txErr;
      } finally {
        session.endSession();
      }
    } catch (sessionErr) {
      if (sessionErr instanceof NotFoundError || sessionErr instanceof ConflictError || sessionErr instanceof ValidationError) {
        throw sessionErr;
      }

      // Standalone MongoDB fallback
      const updated = await Equipment.findOneAndUpdate(
        { _id: equipmentId, status: 'available' },
        updateFields,
        { returnDocument: 'after' }
      );

      if (!updated) {
        const exists = await Equipment.findById(equipmentId);
        if (!exists) throw new NotFoundError('Equipment not found');
        throw new ConflictError('Equipment is already assigned');
      }

      await EquipmentHistory.create([{
        equipment_id: updated._id,
        action: 'assigned',
        user_id: assignedToId,
        performed_by: performedById,
      }]);

      return updated;
    }
  }

  async returnEquipment(equipmentId, performedById) {
    try {
      const session = await mongoose.startSession();
      try {
        session.startTransaction();

        const equipment = await Equipment.findById(equipmentId).session(session);
        if (!equipment) {
          await session.abortTransaction();
          throw new NotFoundError('Equipment not found');
        }
        if (equipment.status === 'available') {
          await session.abortTransaction();
          throw new ValidationError('Equipment is already available');
        }

        const updated = await Equipment.findOneAndUpdate(
          { _id: equipmentId, status: { $ne: 'available' } },
          {
            status: 'available',
            $unset: { assigned_to: 1, assigned_date: 1, expected_return_date: 1 }
          },
          { returnDocument: 'after', session }
        );

        if (!updated) {
          await session.abortTransaction();
          throw new ValidationError('Equipment is already available');
        }

        await EquipmentHistory.create([{
          equipment_id: equipmentId,
          action: 'returned',
          user_id: performedById,
          performed_by: performedById,
        }], { session });

        await session.commitTransaction();
        return updated;
      } catch (txErr) {
        await session.abortTransaction();
        throw txErr;
      } finally {
        session.endSession();
      }
    } catch (sessionErr) {
      if (sessionErr instanceof NotFoundError || sessionErr instanceof ValidationError || sessionErr instanceof ConflictError) {
        throw sessionErr;
      }

      const equipment = await Equipment.findById(equipmentId);
      if (!equipment) throw new NotFoundError('Equipment not found');
      if (equipment.status === 'available') throw new ValidationError('Equipment is already available');

      const updated = await Equipment.findOneAndUpdate(
        { _id: equipmentId, status: { $ne: 'available' } },
        {
          status: 'available',
          $unset: { assigned_to: 1, assigned_date: 1, expected_return_date: 1 }
        },
        { returnDocument: 'after' }
      );

      if (!updated) {
        throw new ValidationError('Equipment is already available');
      }

      await EquipmentHistory.create([{
        equipment_id: equipmentId,
        action: 'returned',
        performed_by: performedById,
      }]);

      return updated;
    }
  }

  async logMaintenance(equipmentId, action, notes, cost, performedById) {
    const equipment = await Equipment.findById(equipmentId);
    if (!equipment) throw new NotFoundError('Equipment not found');

    const record = await MaintenanceRecord.create({
      equipment_id: equipmentId,
      action,
      notes: notes || '',
      cost: cost ? parseFloat(cost) : 0,
      performed_by: performedById,
    });

    await EquipmentHistory.create({
      equipment_id: equipmentId,
      action: 'maintenance',
      performed_by: performedById,
      notes: `${action}${notes ? ': ' + notes : ''}`,
    });

    return record;
  }
}

module.exports = new EquipmentService();
