import express from 'express';
import {
  submitFeedback,
  getMyFeedback,
  getPendingFeedback,
  getEventFeedback,
  deleteMyFeedback
} from '../controllers/feedbackController.js';
import { verifyToken } from '../middleware/authMiddleware.js';

const router = express.Router();

// Every feedback route requires a logged-in student.
router.use(verifyToken);

router.post('/', submitFeedback);
router.get('/mine', getMyFeedback);
router.get('/pending', getPendingFeedback);
router.get('/event/:eventId', getEventFeedback);
router.delete('/:id', deleteMyFeedback);

export default router;
