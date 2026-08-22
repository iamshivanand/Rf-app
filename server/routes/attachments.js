const express = require('express');
const crypto = require('crypto');
const Attachment = require('../models/Attachment');
const { authenticate, authorize } = require('../middleware/auth');

const router = express.Router();

router.post('/presign', authenticate, async (req, res) => {
  try {
    const { file_name, file_type, context_type, context_id } = req.body;
    if (!file_name || !file_type || !context_type || !context_id) {
      return res.status(400).json({ error: 'file_name, file_type, context_type, context_id are required' });
    }

    const validContexts = ['task', 'equipment', 'user'];
    if (!validContexts.includes(context_type)) {
      return res.status(400).json({ error: 'context_type must be: task, equipment, or user' });
    }

    const attachment = await Attachment.create({
      file_name,
      file_type,
      context_type,
      context_id,
      uploaded_by: req.user.id,
      file_url: '',
    });

    const uploadToken = crypto.randomBytes(32).toString('hex');
    const uploadUrl = `/api/attachments/upload/${attachment._id}?token=${uploadToken}`;

    attachment.file_url = uploadUrl;
    await attachment.save();

    res.json({ upload_url: uploadUrl, attachment_id: attachment._id });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.post('/:id/confirm', authenticate, async (req, res) => {
  try {
    const attachment = await Attachment.findById(req.params.id);
    if (!attachment) return res.status(404).json({ error: 'Attachment not found' });

    attachment.upload_completed = true;
    await attachment.save();

    res.json({ message: 'Upload confirmed', attachment_id: attachment._id });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.get('/', authenticate, async (req, res) => {
  try {
    const { context_type, context_id } = req.query;
    if (!context_type || !context_id) {
      return res.status(400).json({ error: 'context_type and context_id are required' });
    }

    const attachments = await Attachment.find({ context_type, context_id })
      .populate('uploaded_by', 'name')
      .sort({ createdAt: -1 });

    res.json({ data: attachments });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.delete('/:id', authenticate, authorize('admin', 'task_assigner'), async (req, res) => {
  try {
    const attachment = await Attachment.findByIdAndDelete(req.params.id);
    if (!attachment) return res.status(404).json({ error: 'Attachment not found' });
    res.json({ message: 'Attachment deleted' });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

module.exports = router;
