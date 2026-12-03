import { CircleCheck } from 'lucide-react';
import './Toast.css';

// Thông báo nhỏ
export default function Toast({ message }) {
  if (!message) return null;
  return (
    <div className="ui-toast" role="status">
      <CircleCheck size={18} />
      <span>{message}</span>
    </div>
  );
}
