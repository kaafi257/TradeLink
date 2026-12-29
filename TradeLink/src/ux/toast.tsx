import { useSyncExternalStore } from "react";

type T = { id: number; text: string; undo?: () => void };
let list: T[] = []; let n = 0; const subs = new Set<() => void>();
const emit = () => subs.forEach(f => f());
const drop = (id: number) => { list = list.filter(t => t.id !== id); emit(); };

/** Small message at the bottom of the screen. Pass `undo` to give a few seconds to take the action back. */
export function toast(text: string, undo?: () => void) {
  const id = ++n; list = [...list.slice(-2), { id, text, undo }]; emit();
  window.setTimeout(() => drop(id), undo ? 6500 : 3200);
}

export function ToastHost() {
  const items = useSyncExternalStore(f => { subs.add(f); return () => { subs.delete(f); }; }, () => list, () => list);
  if (!items.length) return null;
  return (
    <div className="ux-toasts" role="status" aria-live="polite">
      {items.map(t => (
        <div className="ux-toast" key={t.id}>
          <span>{t.text}</span>
          {t.undo && <button type="button" onClick={() => { const u = t.undo; drop(t.id); u?.(); }}>Undo</button>}
        </div>
      ))}
    </div>
  );
}
