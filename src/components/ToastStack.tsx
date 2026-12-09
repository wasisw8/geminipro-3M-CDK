import type { ToastItem } from '../hooks/useToast';

export function ToastStack({ toasts }: { toasts: ToastItem[] }) {
  if (!toasts.length) return null;
  return (
    <div className="toast-stack" role="status" aria-live="polite">
      {toasts.map((item) => (
        <div key={item.id} className={`toast toast--${item.tone}`}>
          <span>{item.text}</span>
        </div>
      ))}
    </div>
  );
}
