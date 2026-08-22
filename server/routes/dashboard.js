const express = require('express');
const User = require('../models/User');
const Equipment = require('../models/Equipment');
const { Task } = require('../models/Task');
const { authenticate } = require('../middleware/auth');

const router = express.Router();

router.get('/stats', authenticate, async (req, res) => {
  try {
    const userId = req.user.id;
    let stats;

    if (req.user.role === 'admin') {
      const [totalUsers, totalEquipment, availableEquipment, assignedEquipment, totalTasks, pendingTasks, inProgressTasks, completedTasks] = await Promise.all([
        User.countDocuments(),
        Equipment.countDocuments(),
        Equipment.countDocuments({ status: 'available' }),
        Equipment.countDocuments({ status: 'assigned' }),
        Task.countDocuments(),
        Task.countDocuments({ status: 'pending' }),
        Task.countDocuments({ status: 'in_progress' }),
        Task.countDocuments({ status: 'completed' }),
      ]);
      stats = { totalUsers, totalEquipment, availableEquipment, assignedEquipment, totalTasks, pendingTasks, inProgressTasks, completedTasks };
    } else if (req.user.role === 'worker') {
      const [myEquipment, totalTasks, pendingTasks, inProgressTasks, completedTasks] = await Promise.all([
        Equipment.countDocuments({ assigned_to: userId }),
        Task.countDocuments({ assigned_to: userId }),
        Task.countDocuments({ assigned_to: userId, status: 'pending' }),
        Task.countDocuments({ assigned_to: userId, status: 'in_progress' }),
        Task.countDocuments({ assigned_to: userId, status: 'completed' }),
      ]);
      stats = { myEquipment, totalTasks, pendingTasks, inProgressTasks, completedTasks };
    } else if (req.user.role === 'task_assigner') {
      const [totalEquipment, availableEquipment, totalTasks, pendingTasks, inProgressTasks, completedTasks] = await Promise.all([
        Equipment.countDocuments(),
        Equipment.countDocuments({ status: 'available' }),
        Task.countDocuments({ assigned_by: userId }),
        Task.countDocuments({ assigned_by: userId, status: 'pending' }),
        Task.countDocuments({ assigned_by: userId, status: 'in_progress' }),
        Task.countDocuments({ assigned_by: userId, status: 'completed' }),
      ]);
      stats = { totalEquipment, availableEquipment, totalTasks, pendingTasks, inProgressTasks, completedTasks };
    }

    res.json(stats);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

module.exports = router;
