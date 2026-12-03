import { createContext, useContext } from 'react';

export const SoftphoneContext = createContext(null);

// Softphone dùng chung
export function useSoftphoneContext() {
  const value = useContext(SoftphoneContext);
  if (!value) throw new Error('useSoftphoneContext phải được dùng bên trong SoftphoneProvider');
  return value;
}
