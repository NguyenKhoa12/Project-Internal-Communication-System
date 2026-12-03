import { useEffect, useState } from 'react';

// Thông báo nhỏ
export function useToast(duration = 3000) {
  const [message, setMessage] = useState('');

  useEffect(() => {
    if (!message) return undefined;
    const timer = setTimeout(() => setMessage(''), duration);
    return () => clearTimeout(timer);
  }, [message, duration]);

  return [message, setMessage];
}
