const mongoose = require('mongoose');
const bcrypt = require('bcryptjs');
require('dotenv').config();

const User = require('./models/User');
const Equipment = require('./models/Equipment');
const { Task } = require('./models/Task');
const EquipmentHistory = require('./models/EquipmentHistory');

async function seed() {
  const uri = process.env.MONGO_URI || 'mongodb://localhost:27017/lab_management';
  await mongoose.connect(uri);
  console.log('Connected to MongoDB');

  // Clear existing data
  await Promise.all([
    User.deleteMany({}),
    Equipment.deleteMany({}),
    Task.deleteMany({}),
    EquipmentHistory.deleteMany({}),
  ]);
  console.log('Cleared existing data');

  const hash = await bcrypt.hash('password123', 10);

  // Create users
  const admin = await User.create({ name: 'Admin User', email: 'admin@test.com', password: hash, role: 'admin' });
  const assigner = await User.create({ name: 'Assigner User', email: 'assigner@test.com', password: hash, role: 'task_assigner' });
  const worker1 = await User.create({ name: 'Alice Worker', email: 'alice@test.com', password: hash, role: 'worker' });
  const worker2 = await User.create({ name: 'Bob Worker', email: 'bob@test.com', password: hash, role: 'worker' });
  console.log('Created users:');
  console.log(`  admin@test.com / password123 (admin)`);
  console.log(`  assigner@test.com / password123 (task_assigner)`);
  console.log(`  alice@test.com / password123 (worker)`);
  console.log(`  bob@test.com / password123 (worker)`);

  // Create equipment
  const equip1 = await Equipment.create({ name: 'Microscope X200', description: 'High-resolution digital microscope', serial_no: 'MIC-2024-001', status: 'available', created_by: admin._id });
  const equip2 = await Equipment.create({ name: 'Centrifuge C500', description: 'Refrigerated centrifuge, 5000 RPM', serial_no: 'CEN-2024-002', status: 'available', created_by: admin._id });
  const equip3 = await Equipment.create({ name: 'Spectrophotometer', description: 'UV-Vis spectrophotometer', serial_no: 'SPE-2024-003', status: 'available', created_by: admin._id });
  const equip4 = await Equipment.create({ name: 'PCR Thermocycler', description: '96-well PCR machine', serial_no: 'PCR-2024-004', status: 'available', created_by: admin._id });
  const equip5 = await Equipment.create({ name: 'Analytical Balance', description: 'Precision balance, 0.1mg accuracy', serial_no: 'BAL-2024-005', status: 'available', created_by: admin._id });
  console.log('Created 5 equipment items');

  // Assign some equipment
  try {
    const assignSession = await mongoose.startSession();
    try {
      assignSession.startTransaction();
      await Equipment.findOneAndUpdate(
        { _id: equip1._id, status: 'available' },
        { status: 'assigned', assigned_to: worker1._id, assigned_date: new Date() },
        { returnDocument: 'after', session: assignSession }
      );
      await EquipmentHistory.create([{ equipment_id: equip1._id, action: 'assigned', user_id: worker1._id, performed_by: admin._id }], { session: assignSession });
      await assignSession.commitTransaction();
    } catch (e) {
      await assignSession.abortTransaction();
      throw e;
    } finally {
      assignSession.endSession();
    }
  } catch (err) {
    await Equipment.findOneAndUpdate(
      { _id: equip1._id, status: 'available' },
      { status: 'assigned', assigned_to: worker1._id, assigned_date: new Date() }
    );
    await EquipmentHistory.create([{ equipment_id: equip1._id, action: 'assigned', user_id: worker1._id, performed_by: admin._id }]);
  }
  console.log('Assigned Microscope to Alice');

  // Create tasks
  await Task.create({ title: 'Calibrate Microscope', description: 'Run calibration routine on the microscope', status: 'pending', priority: 'high', assigned_by: assigner._id, assigned_to: worker1._id });
  await Task.create({ title: 'Clean Centrifuge', description: 'Deep clean the centrifuge rotor and chamber', status: 'pending', priority: 'medium', assigned_by: admin._id, assigned_to: worker2._id });
  const task3 = await Task.create({ title: 'Order Reagents', description: 'Order new batch of reagents for next week', status: 'pending', priority: 'low', assigned_by: assigner._id, assigned_to: worker1._id });
  await Task.create({ title: 'Update Inventory', description: 'Update chemical inventory spreadsheet', status: 'completed', priority: 'medium', assigned_by: assigner._id, assigned_to: worker2._id, completed_at: new Date() });
  await Task.create({ title: 'Review Safety Protocols', description: 'Annual safety protocol review', status: 'in_progress', priority: 'high', assigned_by: admin._id, assigned_to: worker1._id });
  console.log('Created 5 tasks');

  await mongoose.disconnect();
  console.log('\nSeed complete! You can now log in with the sample credentials.');
}

seed().catch(e => { console.error('Seed failed:', e.message); process.exit(1); });
