import { describe, expect, it, beforeAll, afterAll } from '@jest/globals';
import request from 'supertest';
import mongoose from 'mongoose';
import { app } from '../server';

describe('Server Tests', () => {
  beforeAll(async () => {
    // Connect to test database
    await mongoose.connect(process.env.MONGODB_URI || 'mongodb://localhost:27017/wavelength_test');
  }, 10000); // 10 second timeout

  afterAll(async () => {
    // Close database connection
    await mongoose.connection.close();
  }, 10000); // 10 second timeout

  describe('GET /', () => {
    it('should return welcome message', async () => {
      const response = await request(app).get('/');
      expect(response.status).toBe(200);
      expect(response.body).toHaveProperty('message', 'Welcome to Wavelength API');
    });
  });
}); 