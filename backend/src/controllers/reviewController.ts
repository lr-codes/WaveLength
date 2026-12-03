import { Request, Response, NextFunction } from 'express';
import { Review } from '../models/Review';

export const createReview = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const review = new Review({
      ...req.body,
      user: req.user?._id
    });
    await review.save();
    res.status(201).json(review);
  } catch (error) {
    next(error);
  }
};

export const getReviews = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const reviews = await Review.find({ album: req.params.albumId })
      .populate('user', 'username');
    res.json(reviews);
  } catch (error) {
    next(error);
  }
};

export const updateReview = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const review = await Review.findOneAndUpdate(
      { _id: req.params.id, user: req.user?._id },
      req.body,
      { new: true }
    );
    if (!review) {
      return res.status(404).json({ message: 'Review not found' });
    }
    res.json(review);
  } catch (error) {
    next(error);
  }
};

export const deleteReview = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const review = await Review.findOneAndDelete({ _id: req.params.id, user: req.user?._id });
    if (!review) {
      return res.status(404).json({ message: 'Review not found' });
    }
    res.json({ message: 'Review deleted' });
  } catch (error) {
    next(error);
  }
};