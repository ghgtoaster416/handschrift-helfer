// Keeps a dialog or menu on screen for a moment after it is closed, so it can fade out
// (.leaving in styles.css) instead of vanishing.
import { useEffect, useRef, useState, type ReactNode } from 'react';

const LEAVE_MS = 180;

export function Presence({ show, children }: { show: boolean; children: ReactNode }) {
  const last = useRef<ReactNode>(null);
  if (show) last.current = children;
  const [prev, setPrev] = useState(show);
  const [leaving, setLeaving] = useState(false);
  if (show !== prev) {
    setPrev(show);
    setLeaving(!show);
  }
  useEffect(() => {
    if (!leaving) return;
    const t = setTimeout(() => setLeaving(false), LEAVE_MS);
    return () => clearTimeout(t);
  }, [leaving]);
  if (!show && !leaving) return null;
  // the same wrapper while open and while leaving, so the dialog is not rebuilt
  return (
    <div className={leaving ? 'leaving' : undefined} style={{ display: 'contents' }}>
      {show ? children : last.current}
    </div>
  );
}
