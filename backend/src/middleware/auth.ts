import { Request, Response, NextFunction } from 'express';
import jwt, { JwtPayload } from 'jsonwebtoken';

export const JWT_SECRET = () => process.env.JWT_SECRET || 'your_jwt_secret_here';

export function signToken(userId: string): string {
  return jwt.sign({ userId }, JWT_SECRET(), { expiresIn: '30d' });
}

export function verifyToken(token: string): string {
  const decoded = jwt.verify(token, JWT_SECRET()) as JwtPayload;
  if (!decoded.userId) throw new Error('Invalid token');
  return decoded.userId as string;
}

export const auth = (req: Request, res: Response, next: NextFunction) => {
  try {
    const token = req.header('Authorization')?.replace('Bearer ', '');
    if (!token) throw new Error();
    const decoded = jwt.verify(token, JWT_SECRET()) as JwtPayload;
    if (!decoded.userId) throw new Error();
    req.user = decoded;
    next();
  } catch (error) {
    res.status(401).json({ message: 'Please authenticate' });
  }
};

/** User id of the authenticated request (use after `auth`). */
export const uid = (req: Request): string => req.user!.userId as string;