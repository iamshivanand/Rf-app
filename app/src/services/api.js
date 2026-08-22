import axios from 'axios';
import AsyncStorage from '@react-native-async-storage/async-storage';

const BASE_URL = process.env.EXPO_PUBLIC_API_URL || 'http://10.0.2.2:5000/api';

const API = axios.create({
  baseURL: BASE_URL,
  timeout: 10000,
});

API.interceptors.request.use(async (config) => {
  const token = await AsyncStorage.getItem('token');
  if (token) {
    config.headers.Authorization = `Bearer ${token}`;
  }
  return config;
});

API.interceptors.response.use(
  (response) => response,
  async (error) => {
    if (error.response?.status === 401) {
      await AsyncStorage.removeItem('token');
      await AsyncStorage.removeItem('user');
    }
    return Promise.reject(error);
  }
);

export const getErrorMessage = (err, fallback = 'Something went wrong') => {
  if (err.response?.data?.error) return err.response.data.error;
  if (err.code === 'ECONNABORTED') return 'Request timed out. Check your connection.';
  if (!err.response) return 'Network error. Please check your connection.';
  return fallback;
};

export const authAPI = {
  register: (data) => API.post('/auth/register', data),
  login: (data) => API.post('/auth/login', data),
  refresh: () => API.post('/auth/refresh'),
  forgotPassword: (data) => API.post('/auth/forgot-password', data),
};

export const userAPI = {
  getAll: (params) => API.get('/users', { params }),
  getById: (id) => API.get(`/users/${id}`),
  update: (id, data) => API.put(`/users/${id}`, data),
  updatePassword: (id, data) => API.put(`/users/${id}/password`, data),
  delete: (id) => API.delete(`/users/${id}`),
};

export const equipmentAPI = {
  getAll: (params) => API.get('/equipment', { params }),
  create: (data) => API.post('/equipment', data),
  update: (id, data) => API.put(`/equipment/${id}`, data),
  assign: (id, data) => API.put(`/equipment/${id}/assign`, data),
  return: (id) => API.put(`/equipment/${id}/return`),
  delete: (id) => API.delete(`/equipment/${id}`),
  getHistory: (id) => API.get(`/equipment/${id}/history`),
};

export const taskAPI = {
  getAll: (params) => API.get('/tasks', { params }),
  create: (data) => API.post('/tasks', data),
  update: (id, data) => API.put(`/tasks/${id}`, data),
  updateStatus: (id, data) => API.put(`/tasks/${id}/status`, data),
  delete: (id) => API.delete(`/tasks/${id}`),
};

export const dashboardAPI = {
  getStats: () => API.get('/dashboard/stats'),
};

export default API;