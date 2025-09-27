
import { rateLimit } from 'express-rate-limit';

// General API rate limiting - More generous for development
export const apiLimiter = rateLimit({
  windowMs: 15 * 60 * 1000, // 15 minutes
  max: 1000, // 1000 requests per window (increased from 100)
  message: { message: 'Too many requests, please try again later' },
  standardHeaders: true,
  legacyHeaders: false,
});

// Strict rate limiting for auth endpoints
export const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000, // 15 minutes
  max: 10, // 10 login attempts per window (increased from 5)
  message: { message: 'Too many login attempts, please try again later' },
  skipSuccessfulRequests: true,
});

// File upload rate limiting
export const uploadLimiter = rateLimit({
  windowMs: 60 * 1000, // 1 minute
  max: 10, // 10 uploads per minute (increased from 3)
  message: { message: 'Too many file uploads, please wait' },
});

// Create order rate limiting - More generous
export const orderLimiter = rateLimit({
  windowMs: 60 * 1000, // 1 minute
  max: 50, // 50 orders per minute (increased from 10)
  message: { message: 'Too many orders created, please slow down' },
});