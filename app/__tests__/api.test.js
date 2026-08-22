jest.mock('@react-native-async-storage/async-storage', () => ({
  getItem: jest.fn(),
  setItem: jest.fn(),
  removeItem: jest.fn(),
}));

jest.mock('axios', () => ({
  create: jest.fn(() => ({
    interceptors: {
      request: { use: jest.fn() },
      response: { use: jest.fn() },
    },
    get: jest.fn(),
    post: jest.fn(),
    put: jest.fn(),
    delete: jest.fn(),
  })),
}));

describe('API Service', () => {
  let api;

  beforeAll(() => {
    api = require('../src/services/api');
  });

  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('should export authAPI with login and register', () => {
    expect(api.authAPI).toBeDefined();
    expect(typeof api.authAPI.login).toBe('function');
    expect(typeof api.authAPI.register).toBe('function');
  });

  it('should export userAPI with CRUD methods', () => {
    expect(api.userAPI).toBeDefined();
    expect(typeof api.userAPI.getAll).toBe('function');
    expect(typeof api.userAPI.getById).toBe('function');
    expect(typeof api.userAPI.update).toBe('function');
    expect(typeof api.userAPI.delete).toBe('function');
    expect(typeof api.userAPI.updatePassword).toBe('function');
  });

  it('should export equipmentAPI with full methods', () => {
    expect(api.equipmentAPI).toBeDefined();
    expect(typeof api.equipmentAPI.getAll).toBe('function');
    expect(typeof api.equipmentAPI.create).toBe('function');
    expect(typeof api.equipmentAPI.update).toBe('function');
    expect(typeof api.equipmentAPI.assign).toBe('function');
    expect(typeof api.equipmentAPI.return).toBe('function');
    expect(typeof api.equipmentAPI.delete).toBe('function');
    expect(typeof api.equipmentAPI.getHistory).toBe('function');
  });

  it('should export taskAPI with CRUD methods', () => {
    expect(api.taskAPI).toBeDefined();
    expect(typeof api.taskAPI.getAll).toBe('function');
    expect(typeof api.taskAPI.create).toBe('function');
    expect(typeof api.taskAPI.update).toBe('function');
    expect(typeof api.taskAPI.updateStatus).toBe('function');
    expect(typeof api.taskAPI.delete).toBe('function');
  });

  it('should export dashboardAPI', () => {
    expect(api.dashboardAPI).toBeDefined();
    expect(typeof api.dashboardAPI.getStats).toBe('function');
  });
});