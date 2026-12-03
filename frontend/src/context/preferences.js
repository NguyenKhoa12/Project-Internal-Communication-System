import { createContext, useContext } from 'react';

export const PreferencesContext = createContext(null);

// Ngôn ngữ và giao diện sáng/tối
export function usePreferences() {
  const value = useContext(PreferencesContext);
  if (!value) throw new Error('usePreferences phải được dùng bên trong PreferencesProvider');
  return value;
}
