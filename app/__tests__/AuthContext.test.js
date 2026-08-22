import { renderHook, act } from '@testing-library/react-native';
import React from 'react';

const mockLogin = jest.fn();
const mockRegister = jest.fn();
const mockRemoveItem = jest.fn();

jest.mock('@react-native-async-storage/async-storage', () => ({
  getItem: jest.fn(() => Promise.resolve(null)),
  setItem: jest.fn(() => Promise.resolve()),
  removeItem: jest.fn(() => Promise.resolve()),
}));

jest.mock('../src/services/api', () => ({
  authAPI: {
    login: (...args) => mockLogin(...args),
    register: (...args) => mockRegister(...args),
  },
}));

const { AuthProvider, useAuth } = require('../src/context/AuthContext');

describe('AuthContext', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockLogin.mockReset();
    mockRegister.mockReset();
  });

  it('should provide login function', () => {
    const { result } = renderHook(() => useAuth(), { wrapper: AuthProvider });
    expect(typeof result.current.login).toBe('function');
  });

  it('should provide register function', () => {
    const { result } = renderHook(() => useAuth(), { wrapper: AuthProvider });
    expect(typeof result.current.register).toBe('function');
  });

  it('should provide logout function', () => {
    const { result } = renderHook(() => useAuth(), { wrapper: AuthProvider });
    expect(typeof result.current.logout).toBe('function');
  });

  it('should start with loading true', () => {
    const { result } = renderHook(() => useAuth(), { wrapper: AuthProvider });
    expect(result.current.loading).toBe(true);
    expect(result.current.user).toBeNull();
  });
});