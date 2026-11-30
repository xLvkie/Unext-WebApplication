import { Injectable, signal } from '@angular/core';

export type ToastType = 'success' | 'info' | 'warning' | 'error';

export interface ToastData {
  message: string;
  type: ToastType;
}

export interface ToastItem extends ToastData {
  id: string;
  durationMs: number;
  leaving: boolean;
}

@Injectable({
  providedIn: 'root'
})
export class ToastService {
  private readonly MAX_VISIBLE = 5;
  private readonly EXIT_DURATION_MS = 200;

  readonly toasts = signal<ToastItem[]>([]);

  private readonly timers = new Map<string, ReturnType<typeof setTimeout>>();
  private readonly removalTimers = new Map<string, ReturnType<typeof setTimeout>>();
  private sequence = 0;

  show(message: string, type: ToastType = 'info', durationMs = 4000): string {
    const clean = (message || '').trim();
    if (!clean) {
      return '';
    }

    const id = `toast-${Date.now()}-${++this.sequence}`;
    const item: ToastItem = {
      id,
      message: clean,
      type,
      durationMs,
      leaving: false
    };

    const active = this.toasts().filter((t) => !t.leaving);
    if (active.length >= this.MAX_VISIBLE) {
      const oldest = active[0];
      if (oldest) {
        this.dismiss(oldest.id);
      }
    }

    this.toasts.update((list) => [...list, item]);

    const lifeTimer = setTimeout(() => {
      this.timers.delete(id);
      this.dismiss(id);
    }, durationMs);
    this.timers.set(id, lifeTimer);

    return id;
  }

  dismiss(id: string): void {
    const existingTimer = this.timers.get(id);
    if (existingTimer) {
      clearTimeout(existingTimer);
      this.timers.delete(id);
    }

    const current = this.toasts().find((t) => t.id === id);
    if (!current || current.leaving) {
      return;
    }

    this.toasts.update((list) =>
      list.map((t) => (t.id === id ? { ...t, leaving: true } : t))
    );

    const exitTimer = setTimeout(() => {
      this.removalTimers.delete(id);
      this.toasts.update((list) => list.filter((t) => t.id !== id));
    }, this.EXIT_DURATION_MS);
    this.removalTimers.set(id, exitTimer);
  }

  clearAll(): void {
    for (const timer of this.timers.values()) {
      clearTimeout(timer);
    }
    for (const timer of this.removalTimers.values()) {
      clearTimeout(timer);
    }
    this.timers.clear();
    this.removalTimers.clear();
    this.toasts.set([]);
  }
}
