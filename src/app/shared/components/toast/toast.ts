import { CommonModule } from '@angular/common';
import { Component, inject } from '@angular/core';
import { ToastService, ToastType, ToastData, ToastItem } from '../../../core/services/toast.service';

export type { ToastType, ToastData, ToastItem };

@Component({
  selector: 'app-toast',
  standalone: true,
  imports: [CommonModule],
  templateUrl: './toast.html'
})
export class Toast {
  readonly toastService = inject(ToastService);

  dismissToast(id: string): void {
    this.toastService.dismiss(id);
  }
}
