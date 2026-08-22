const jwt = require('jsonwebtoken');

process.env.JWT_SECRET = 'test_secret';

const { authenticate, authorize } = require('../middleware/auth');

describe('Auth Middleware', () => {
  let mockReq, mockRes, mockNext;

  beforeEach(() => {
    mockReq = { header: jest.fn() };
    mockRes = {
      status: jest.fn().mockReturnThis(),
      json: jest.fn(),
    };
    mockNext = jest.fn();
  });

  describe('authenticate', () => {
    it('should call next() with valid token', () => {
      const token = jwt.sign({ id: 1, role: 'admin' }, 'test_secret');
      mockReq.header.mockReturnValue(`Bearer ${token}`);

      authenticate(mockReq, mockRes, mockNext);

      expect(mockNext).toHaveBeenCalled();
      expect(mockReq.user.id).toBe(1);
    });

    it('should return 401 if no token', () => {
      mockReq.header.mockReturnValue(undefined);

      authenticate(mockReq, mockRes, mockNext);

      expect(mockRes.status).toHaveBeenCalledWith(401);
      expect(mockRes.json).toHaveBeenCalledWith({ error: 'Access denied. No token provided.' });
    });

    it('should return 401 with expired token', () => {
      const token = jwt.sign({ id: 1, role: 'admin' }, 'test_secret', { expiresIn: '0s' });
      mockReq.header.mockReturnValue(`Bearer ${token}`);

      authenticate(mockReq, mockRes, mockNext);

      expect(mockRes.status).toHaveBeenCalledWith(401);
    });

    it('should return 401 with invalid token', () => {
      mockReq.header.mockReturnValue('Bearer invalid-token');

      authenticate(mockReq, mockRes, mockNext);

      expect(mockRes.status).toHaveBeenCalledWith(401);
      expect(mockRes.json).toHaveBeenCalledWith({ error: 'Invalid token.' });
    });
  });

  describe('authorize', () => {
    it('should call next() if role matches', () => {
      mockReq.user = { role: 'admin' };
      const middleware = authorize('admin', 'task_assigner');

      middleware(mockReq, mockRes, mockNext);

      expect(mockNext).toHaveBeenCalled();
    });

    it('should return 403 if role does not match', () => {
      mockReq.user = { role: 'worker' };
      const middleware = authorize('admin');

      middleware(mockReq, mockRes, mockNext);

      expect(mockRes.status).toHaveBeenCalledWith(403);
      expect(mockRes.json).toHaveBeenCalledWith({ error: 'Access denied. Insufficient permissions.' });
    });
  });
});