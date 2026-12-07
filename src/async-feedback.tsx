import { LoaderCircle } from "lucide-react";
import { useEffect, useState, type ComponentProps } from "react";

export function useDelayedFeedback(pending: boolean, delay = 200) {
  const [visible, setVisible] = useState(false);
  useEffect(() => {
    if (!pending) {
      setVisible(false);
      return;
    }
    const timer = window.setTimeout(() => setVisible(true), delay);
    return () => window.clearTimeout(timer);
  }, [pending, delay]);
  return pending && visible;
}

type PendingButtonProps = Omit<ComponentProps<"button">, "children"> & {
  pending: boolean;
  label: string;
  pendingLabel: string;
};

export function PendingButton({ pending, label, pendingLabel, disabled, className, ...props }: PendingButtonProps) {
  const visible = useDelayedFeedback(pending);
  return <button {...props} className={["pending-button", className].filter(Boolean).join(" ")} disabled={pending || disabled}
    aria-label={visible ? pendingLabel : label} aria-busy={pending}>
    <span aria-hidden="true" className="pending-button-measure"><LoaderCircle />{pendingLabel}</span>
    <span aria-hidden="true" className="pending-button-measure">{label}</span>
    <span aria-hidden="true">{visible ? <><LoaderCircle className="spinner" />{pendingLabel}</> : label}</span>
  </button>;
}
