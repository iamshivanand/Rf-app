import React from 'react';
import { Text, Pressable } from 'react-native';
import { render, fireEvent, act } from '@testing-library/react-native';
import { ThemeProvider, useTheme } from '../src/context/ThemeContext';
import AsyncStorage from '@react-native-async-storage/async-storage';

// Mock AsyncStorage
jest.mock('@react-native-async-storage/async-storage', () => ({
  getItem: jest.fn(() => Promise.resolve(null)),
  setItem: jest.fn(() => Promise.resolve()),
}));

function TestComponent() {
  const { themeMode, colors, toggleTheme } = useTheme();
  return (
    <>
      <Text testID="theme-mode">{themeMode}</Text>
      <Text testID="primary-color">{colors.primary}</Text>
      <Pressable testID="toggle-btn" onPress={toggleTheme} />
    </>
  );
}

describe('ThemeContext', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('provides default dark theme', async () => {
    const { getByTestId } = render(
      <ThemeProvider>
        <TestComponent />
      </ThemeProvider>
    );

    // Initial load will be dark by default
    expect(getByTestId('theme-mode').children[0]).toBe('dark');
    expect(getByTestId('primary-color').children[0]).toBe('#6366F1');
  });

  it('toggles theme when toggleTheme is called', async () => {
    const { getByTestId } = render(
      <ThemeProvider>
        <TestComponent />
      </ThemeProvider>
    );

    const toggleBtn = getByTestId('toggle-btn');
    
    // Toggle to light
    await act(async () => {
      fireEvent.press(toggleBtn);
    });

    expect(getByTestId('theme-mode').children[0]).toBe('light');
    expect(AsyncStorage.setItem).toHaveBeenCalledWith('themeMode', 'light');

    // Toggle back to dark
    await act(async () => {
      fireEvent.press(toggleBtn);
    });

    expect(getByTestId('theme-mode').children[0]).toBe('dark');
    expect(AsyncStorage.setItem).toHaveBeenCalledWith('themeMode', 'dark');
  });
});
