import { Component, computed, inject, input, output } from '@angular/core';
import { DomSanitizer, SafeResourceUrl } from '@angular/platform-browser';
import { safePdfResourceUrl } from '../../../core/utils/safe-url';

@Component({
  selector: 'app-profile-cv-card',
  standalone: true,
  templateUrl: './profile-cv-card.html'
})
export class ProfileCvCard {
  private sanitizer = inject(DomSanitizer);

  cvUrl = input<string | null | undefined>(null);
  cvFileName = input<string | null | undefined>(null);
  cvFileSize = input<string | null | undefined>(null);
  fullName = input<string>('Postulante');

  uploadClick = output<void>();
  downloadClick = output<void>();
  removeClick = output<void>();

  isPdfCv = computed(() => {
    const url = (this.cvUrl() || '').trim();
    const name = (this.cvFileName() || '').toLowerCase();
    return url.startsWith('data:application/pdf;base64,') || name.endsWith('.pdf');
  });

  cvSafePreviewUrl = computed<SafeResourceUrl | null>(() => {
    const url = this.cvUrl();
    if (!url || !this.isPdfCv()) return null;
    return safePdfResourceUrl(url, this.sanitizer);
  });
}