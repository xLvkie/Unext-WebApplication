import { CommonModule } from '@angular/common';
import { Component, ElementRef, HostListener, inject, input, output, signal } from '@angular/core';

export interface KebabMenuItem {
  id: string;
  label: string;
  icon?: 'pin' | 'edit' | 'copy' | 'trash' | 'close' | 'eye';
  variant?: 'default' | 'warning' | 'danger';
  disabled?: boolean;
}

@Component({
  selector: 'app-kebab-menu',
  standalone: true,
  imports: [CommonModule],
  templateUrl: './kebab-menu.html'
})
export class KebabMenu {
  private readonly elRef = inject(ElementRef<HTMLElement>);

  items = input<KebabMenuItem[]>([]);
  ariaLabel = input<string>('Más opciones');
  tooltip = input<string>('Más opciones');

  selected = output<string>();

  readonly isOpen = signal(false);

  @HostListener('document:click', ['$event'])
  onDocumentClick(event: Event): void {
    if (!this.isOpen()) return;
    const target = event.target as Node | null;
    if (target && !this.elRef.nativeElement.contains(target)) {
      this.isOpen.set(false);
    }
  }

  @HostListener('document:keydown.escape')
  onEscape(): void {
    if (this.isOpen()) {
      this.isOpen.set(false);
    }
  }

  toggle(event: Event): void {
    event.stopPropagation();
    this.isOpen.update((v) => !v);
  }

  selectItem(item: KebabMenuItem, event: Event): void {
    event.stopPropagation();
    if (item.disabled) return;
    this.isOpen.set(false);
    this.selected.emit(item.id);
  }
}
