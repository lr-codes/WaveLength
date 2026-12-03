import express, { Request, Response, NextFunction } from 'express';
import { auth } from '../middleware/auth';
import { createReview, getReviews, updateReview, deleteReview } from '../controllers/reviewController';

const router = express.Router();

router.post('/', auth, async (req: Request, res: Response, next: NextFunction) => {
  try {
    await createReview(req, res, next);
  } catch (error) {
    next(error);
  }
});

router.get('/album/:albumId', async (req: Request, res: Response, next: NextFunction) => {
  try {
    await getReviews(req, res, next);
  } catch (error) {
    next(error);
  }
});

router.put('/:id', auth, async (req: Request, res: Response, next: NextFunction) => {
  try {
    await updateReview(req, res, next);
  } catch (error) {
    next(error);
  }
});

router.delete('/:id', auth, async (req: Request, res: Response, next: NextFunction) => {
  try {
    await deleteReview(req, res, next);
  } catch (error) {
    next(error);
  }
});

export default router;