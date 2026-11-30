import { CommonModule } from '@angular/common';
import { Component, computed, effect, input, signal } from '@angular/core';
import { initials } from '../../../core/utils/format';

export type AvatarSize = 'xs' | 'sm' | 'md' | 'lg' | 'xl';
export type AvatarShape = 'circle' | 'rounded';
export type AvatarTone = 'primary' | 'institutional' | 'neutral';

@Component({
  selector: 'app-user-avatar',
  standalone: true,
  imports: [CommonModule],
  templateUrl: './user-avatar.html'
})
export class UserAvatar {
  src = input<string | null | undefined>(null);
  name = input<string>('');
  size = input<AvatarSize>('md');
  shape = input<AvatarShape>('circle');
  loading = input<boolean>(false);
  tone = input<AvatarTone>('primary');

  readonly imgFailed = signal(false);

  readonly sizeClass = computed(() => {
    switch (this.size()) {
      case 'xs':
        return 'w-7 h-7 text-[10px]';
      case 'sm':
        return 'w-8 h-8 text-xs';
      case 'lg':
        return 'w-12 h-12 text-sm';
      case 'xl':
        return 'w-20 h-20 text-2xl';
      default:
        return 'w-10 h-10 text-xs';
    }
  });

  readonly shapeClass = computed(() =>
    this.shape() === 'rounded' ? 'rounded-2xl' : 'rounded-full'
  );

  readonly toneClass = computed(() => {
    switch (this.tone()) {
      case 'institutional':
        return 'bg-[#059669]/15 text-[#059669] border-[#059669]/25';
      case 'neutral':
        return 'bg-gray-100 text-gray-700 border-gray-200';
      default:
        return 'bg-[#274DEA]/10 text-[#274DEA] border-[#274DEA]/20';
    }
  });

  readonly initialsText = computed(() => initials(this.name(), 'U'));

  constructor() {
    effect(() => {
      this.src();
      this.imgFailed.set(false);
    });
  }

  onAvatarError(): void {
    this.imgFailed.set(true);
  }
}
