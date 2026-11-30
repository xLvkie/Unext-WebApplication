import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { HttpClient } from '@angular/common/http';
import { Router, RouterLink } from '@angular/router';
import { environment } from '../../../../environments/environment';
import { BioOptimizerButton } from '../../../shared/components/bio-optimizer-button/bio-optimizer-button';
import { CreatePostModal } from '../../../shared/components/create-post-modal/create-post-modal';
import { UserAvatar } from '../../../shared/components/user-avatar/user-avatar';
import { KebabMenu, KebabMenuItem } from '../../../shared/components/kebab-menu/kebab-menu';
import { ToastService, ToastType } from '../../../core/services/toast.service';
import { ProfileService } from '../../../core/services/profile.service';
import { FeedService } from '../../../core/services/feed.service';
import { AuthService } from '../../../core/services/auth.service';
import { DirectoryService } from '../../../core/services/directory.service';
import {
  RecruiterProfileRequest,
  RecruiterProfileResponse,
  RecruiterProfileUpdate
} from '../../../core/models/profile.model';
import { FeedPostResponse, maxImportantPostsForRole } from '../../../core/models/feed.model';
import { JobOffer } from '../../../core/models/job.model';
import { readApiError } from '../../../core/utils/api-error';
import { isVideoUrl, resizeImageFile } from '../../../core/utils/file-media';
import { safeExternalHttpUrl } from '../../../core/utils/safe-url';
import {
  formatExpirationRemaining as formatExpirationRemainingUtil,
  formatShortDate,
  initials
} from '../../../core/utils/format';

@Component({
  selector: 'app-recruiter-profile',
  standalone: true,
  imports: [
    CommonModule,
    FormsModule,
    RouterLink,
    BioOptimizerButton,
    CreatePostModal,
    UserAvatar,
    KebabMenu
  ],
  templateUrl: './recruiter-profile.html'
})
export class RecruiterProfile implements OnInit {
  private profileService = inject(ProfileService);
  private feedService = inject(FeedService);
  private authService = inject(AuthService);
  private http = inject(HttpClient);
  readonly directoryService = inject(DirectoryService);
  private toastService = inject(ToastService);
  private router = inject(Router);

  readonly MAX_HEADLINE = 120;
  readonly MAX_BANNER_TEXT = 35;
  readonly MAX_DESCRIPTION = 1500;
  readonly MAX_IMPORTANT_POSTS = maxImportantPostsForRole('RECRUITER');

  isLoading = signal(true);
  isSaving = signal(false);
  isVerifyingOtp = signal(false);
  isFirstTimeOnboarding = signal(false);

  // Modales
  isEditModalOpen = signal(false);
  isBannerModalOpen = signal(false);
  isOtpModalOpen = signal(false);
  isPostModalOpen = signal(false);
  editingPost = signal<FeedPostResponse | null>(null);
  togglingPostId = signal<string | null>(null);

  // Pestaña activa en la Card Principal de Publicaciones de la Empresa
  postsTab = signal<'IMPORTANT' | 'NORMAL'>('IMPORTANT');

  effectiveLogoUrl = computed(() => this.profile().companyLogoUrl || this.authService.userAvatarUrl());

  otpCode = '';
  errorMessage = signal<string | null>(null);
  otpErrorMessage = signal<string | null>(null);

  allCompanyPosts = signal<FeedPostResponse[]>([]);
  companyJobs = signal<JobOffer[]>([]);

  otpDigits: string[] = ['', '', '', '', '', ''];
  isResendingOtp = signal(false);

  profile = signal<RecruiterProfileResponse>({
    id: '',
    userId: '',
    companyName: '',
    ruc: '',
    industry: '',
    headline: '',
    websiteUrl: '',
    description: '',
    companyLogoUrl: null,
    bannerUrl: null,
    bannerText: null,
    isValidated: false,
    isVerified: false,
    validationsCount: 0,
    pendingVerificationCode: null
  });

  form: RecruiterProfileRequest = {
    companyName: '',
    ruc: '',
    industry: '',
    headline: '',
    websiteUrl: '',
    description: '',
    bannerText: '',
    companyLogoUrl: '',
    bannerUrl: ''
  };

  // Apartado 1: Publicaciones importantes (no caducan)
  importantPosts = computed(() =>
    this.allCompanyPosts().filter((p) => Boolean(p.isImportant))
  );

  // Apartado 2: Publicaciones normales (tienen fecha de expiración de 7 días)
  normalPosts = computed(() =>
    this.allCompanyPosts().filter((p) => !p.isImportant)
  );

  companyInitials = computed(() =>
    initials(this.profile().companyName?.trim() || 'Empresa', 'EM')
  );

  safeBannerTitle = computed(() => {
    const custom = this.profile().bannerText?.trim();
    const fallback = this.profile().companyName?.trim() || 'Perfil Corporativo';
    const text = custom || fallback;
    return text.length > this.MAX_BANNER_TEXT ? text.slice(0, this.MAX_BANNER_TEXT) + '…' : text;
  });

  safeBannerSubtitle = computed(() => {
    const h =
      this.profile().headline?.trim() ||
      (this.profile().industry
        ? `${this.profile().industry} · RUC ${this.profile().ruc}`
        : 'Organización aliada en Unext');
    return h.length > 65 ? h.slice(0, 65) + '…' : h;
  });

  activeJobsCount = computed(
    () => this.companyJobs().filter((j) => j.isActive !== false).length
  );

  safeWebsiteUrl = computed(() => safeExternalHttpUrl(this.profile().websiteUrl));

  suggestedPeers = computed(() =>
    this.directoryService.dailyCommunityPeers(this.profile().userId, 6)
  );

  ngOnInit(): void {
    if (!this.authService.getToken()) {
      this.router.navigate(['/login']);
      return;
    }

    this.directoryService.load().subscribe();
    this.loadMyRecruiterProfile();
  }

  loadMyRecruiterProfile(): void {
    this.isLoading.set(true);
    this.profileService.getMyRecruiterProfile().subscribe({
      next: (data) => {
        this.profile.set(data);
        this.syncFormWithProfile(data);
        this.isLoading.set(false);

        if (!data.companyName || !data.ruc) {
          this.isFirstTimeOnboarding.set(true);
          this.isEditModalOpen.set(true);
        } else {
          this.isFirstTimeOnboarding.set(false);
          this.authService.markProfileAsCompleted();

          if (!data.isVerified) {
            this.otpCode = data.pendingVerificationCode || '';
            this.isOtpModalOpen.set(true);
          }
        }

        if (data.userId) {
          this.loadCompanyPosts(data.userId);
        }
        this.loadMyJobOffers();
      },
      error: () => {
        this.isLoading.set(false);
        this.isFirstTimeOnboarding.set(true);
        this.isEditModalOpen.set(true);
      }
    });
  }

  private loadCompanyPosts(userId: string): void {
    this.feedService.getPostsByUser(userId).subscribe({
      next: (posts) => this.allCompanyPosts.set(posts),
      error: () => this.allCompanyPosts.set([])
    });
  }

  private loadMyJobOffers(): void {
    this.http.get<JobOffer[]>(`${environment.apiUrl}/recruiter/jobs`).subscribe({
      next: (jobs) => this.companyJobs.set(jobs),
      error: () => this.companyJobs.set([])
    });
  }

  private syncFormWithProfile(p: RecruiterProfileResponse): void {
    this.form = {
      companyName: p.companyName || '',
      ruc: p.ruc || '',
      industry: p.industry || '',
      headline: (p.headline || '').slice(0, this.MAX_HEADLINE),
      websiteUrl: p.websiteUrl || '',
      description: (p.description || '').slice(0, this.MAX_DESCRIPTION),
      bannerText: (p.bannerText || '').slice(0, this.MAX_BANNER_TEXT),
      companyLogoUrl: p.companyLogoUrl || '',
      bannerUrl: p.bannerUrl || ''
    };
  }

  onLogoSelected(event: Event): void {
    const file = (event.target as HTMLInputElement).files?.[0];
    if (!file || !file.type.startsWith('image/')) return;

    resizeImageFile(file, 400, 400)
      .then((dataUrl) => {
        this.form.companyLogoUrl = dataUrl;
        if (!this.isFirstTimeOnboarding()) {
          this.quickSavePatch({ companyLogoUrl: dataUrl }, 'Logo corporativo actualizado.');
        }
      })
      .catch((err) => {
        this.showToast(
          err instanceof Error ? err.message : 'No se pudo procesar la imagen seleccionada.',
          'error'
        );
      });
  }

  onBannerSelected(event: Event): void {
    const file = (event.target as HTMLInputElement).files?.[0];
    if (!file || !file.type.startsWith('image/')) return;

    resizeImageFile(file, 1584, 396)
      .then((dataUrl) => {
        this.form.bannerUrl = dataUrl;
        if (!this.isFirstTimeOnboarding()) {
          this.quickSavePatch(
            { bannerUrl: dataUrl },
            'Portada corporativa redimensionada (1584×396 px) y guardada.'
          );
          this.isBannerModalOpen.set(false);
        }
      })
      .catch((err) => {
        this.showToast(
          err instanceof Error ? err.message : 'No se pudo procesar la imagen seleccionada.',
          'error'
        );
      });
  }

  removeCustomBanner(): void {
    this.form.bannerUrl = '';
    if (!this.isFirstTimeOnboarding()) {
      this.quickSavePatch({ bannerUrl: '' }, 'Se restauró el banner corporativo autogenerado.');
      this.isBannerModalOpen.set(false);
    }
  }

  saveBannerSettings(): void {
    const cleanText = (this.form.bannerText || '').trim().slice(0, this.MAX_BANNER_TEXT);
    this.quickSavePatch(
      { bannerText: cleanText, bannerUrl: this.form.bannerUrl },
      'Configuración de portada actualizada.'
    );
    this.isBannerModalOpen.set(false);
  }

  private quickSavePatch(patch: Partial<RecruiterProfileRequest>, successMsg: string): void {
    this.profileService.updateRecruiterProfile(patch).subscribe({
      next: (saved) => {
        this.profile.set(saved);
        this.syncFormWithProfile(saved);
        this.showToast(successMsg, 'success');
      },
      error: (err) => {
        this.showToast(readApiError(err, 'No se pudieron guardar los cambios.'), 'error');
      }
    });
  }

  openEditModal(): void {
    this.syncFormWithProfile(this.profile());
    this.errorMessage.set(null);
    this.isEditModalOpen.set(true);
  }

  closeEditModal(): void {
    if (this.isFirstTimeOnboarding()) return;
    this.isEditModalOpen.set(false);
  }

  saveProfile(): void {
    const name = this.form.companyName.trim();
    const ruc = this.form.ruc.trim();
    const wasFirstTime = this.isFirstTimeOnboarding();

    if (!name || (wasFirstTime && !ruc)) {
      this.errorMessage.set('La razón social / nombre de la empresa y el RUC son obligatorios (*).');
      return;
    }

    if (wasFirstTime && !/^(10|20)\d{9}$/.test(ruc)) {
      this.errorMessage.set('El RUC debe tener 11 dígitos numéricos y comenzar con 10 o 20.');
      return;
    }

    this.isSaving.set(true);
    this.errorMessage.set(null);

    const updatePayload: RecruiterProfileUpdate = {
      companyName: name,
      industry: this.form.industry?.trim() || 'Tecnología y Servicios Corporativos',
      headline:
        this.form.headline?.trim().slice(0, this.MAX_HEADLINE) ||
        `${name} · Reclutamiento y Selección en Unext`,
      websiteUrl: this.form.websiteUrl?.trim() || undefined,
      description: this.form.description?.trim().slice(0, this.MAX_DESCRIPTION) || undefined,
      bannerText: this.form.bannerText?.trim().slice(0, this.MAX_BANNER_TEXT) || undefined,
      companyLogoUrl: this.form.companyLogoUrl || undefined,
      bannerUrl: this.form.bannerUrl || undefined
    };

    const request$ = wasFirstTime
      ? this.profileService.createRecruiterProfile({ ...updatePayload, companyName: name, ruc })
      : this.profileService.updateRecruiterProfile(updatePayload);

    request$.subscribe({
      next: (saved) => {
        this.isSaving.set(false);
        this.profile.set(saved);
        this.authService.markProfileAsCompleted();
        this.isFirstTimeOnboarding.set(false);
        this.isEditModalOpen.set(false);

        if (!saved.isVerified) {
          this.otpCode = saved.pendingVerificationCode || '';
          this.isOtpModalOpen.set(true);
          this.showToast(
            'Perfil corporativo creado. Ingresa el código OTP para activar públicamente tu empresa.',
            'info'
          );
        } else {
          this.showToast('¡Perfil corporativo actualizado exitosamente!', 'success');
        }
      },
      error: (err) => {
        this.isSaving.set(false);
        this.errorMessage.set(
          readApiError(err, 'No se pudo guardar el perfil. Verifica los datos ingresados.')
        );
      }
    });
  }

  openOtpModal(): void {
    this.otpErrorMessage.set(null);
    const currentCode = (this.profile().pendingVerificationCode || '').trim();
    if (currentCode.length === 6) {
      this.otpCode = currentCode;
      this.otpDigits = currentCode.split('');
    } else {
      this.otpDigits = ['', '', '', '', '', ''];
      this.otpCode = '';
      this.requestNewOtpCode(true);
    }
    this.isOtpModalOpen.set(true);
  }

  onOtpDigitInput(index: number, event: Event): void {
    const input = event.target as HTMLInputElement;
    const val = input.value.replace(/\D/g, '').slice(-1);
    this.otpDigits[index] = val;
    input.value = val;
    this.otpCode = this.otpDigits.join('');

    if (val && index < 5) {
      const nextInput = document.getElementById(`otp-box-${index + 1}`) as HTMLInputElement | null;
      nextInput?.focus();
      nextInput?.select();
    }
  }

  onOtpDigitKeydown(index: number, event: KeyboardEvent): void {
    if (event.key === 'Backspace' && !this.otpDigits[index] && index > 0) {
      const prevInput = document.getElementById(`otp-box-${index - 1}`) as HTMLInputElement | null;
      prevInput?.focus();
    }
  }

  onOtpPaste(event: ClipboardEvent): void {
    event.preventDefault();
    const pasted = (event.clipboardData?.getData('text') || '').replace(/\D/g, '').slice(0, 6);
    if (!pasted) return;
    for (let i = 0; i < 6; i++) {
      this.otpDigits[i] = pasted[i] || '';
    }
    this.otpCode = this.otpDigits.join('');
  }

  fillOtpFromBackendBadge(): void {
    const code = (this.profile().pendingVerificationCode || '').trim();
    if (code.length === 6) {
      this.otpDigits = code.split('');
      this.otpCode = code;
    }
  }

  requestNewOtpCode(silent = false): void {
    this.isResendingOtp.set(true);
    this.otpErrorMessage.set(null);

    this.profileService.resendOrganizationCode().subscribe({
      next: (res) => {
        this.isResendingOtp.set(false);
        if (res.code) {
          this.profile.update((p) => ({ ...p, pendingVerificationCode: res.code }));
          this.otpDigits = res.code.split('');
          this.otpCode = res.code;
        }
        if (!silent) {
          this.showToast('Nuevo código generado y enviado a tus notificaciones.', 'info');
        }
      },
      error: (err) => {
        this.isResendingOtp.set(false);
        if (!silent) {
          this.otpErrorMessage.set(readApiError(err, 'No se pudo generar un nuevo código.'));
        }
      }
    });
  }

  submitVerifyOrganization(): void {
    const cleanCode = this.otpDigits.join('').trim() || this.otpCode.trim();
    if (cleanCode.length !== 6) {
      this.otpErrorMessage.set('Completa los 6 dígitos del código de verificación.');
      return;
    }

    this.isVerifyingOtp.set(true);
    this.otpErrorMessage.set(null);

    this.profileService.verifyOrganization(cleanCode).subscribe({
      next: (msg) => {
        this.isVerifyingOtp.set(false);
        this.isOtpModalOpen.set(false);
        this.profile.update((curr) => ({
          ...curr,
          isVerified: true,
          pendingVerificationCode: null
        }));
        this.showToast(msg || '¡Organización verificada exitosamente!', 'success');
      },
      error: (err) => {
        this.isVerifyingOtp.set(false);
        this.otpErrorMessage.set(
          readApiError(err, 'Código de verificación incorrecto. Solicita uno nuevo si expiró.')
        );
      }
    });
  }
  // Fijar o desfijar una publicación entre Importantes y Normales
  openCreatePostModal(): void {
    this.editingPost.set(null);
    this.isPostModalOpen.set(true);
  }

  openEditPostModal(post: FeedPostResponse): void {
    this.editingPost.set(post);
    this.isPostModalOpen.set(true);
  }

  closePostModal(): void {
    this.isPostModalOpen.set(false);
    this.editingPost.set(null);
  }

  onPostCreated(created: FeedPostResponse): void {
    this.allCompanyPosts.update((list) => [created, ...list]);
    this.postsTab.set(created.isImportant ? 'IMPORTANT' : 'NORMAL');
    this.showToast(
      created.isImportant
        ? 'Publicación importante fijada en el perfil de la empresa y en el feed.'
        : 'Publicación corporativa compartida (activa por 7 días).',
      'success'
    );
  }

  onPostUpdated(updated: FeedPostResponse): void {
    this.allCompanyPosts.update((list) =>
      list.map((p) => (p.id === updated.id ? { ...p, ...updated } : p))
    );
    this.postsTab.set(updated.isImportant ? 'IMPORTANT' : 'NORMAL');
    this.showToast('Publicación corporativa actualizada correctamente.', 'success');
  }

  handleToggleImportantPost(post: FeedPostResponse): void {
    if (this.togglingPostId()) return;
    this.togglingPostId.set(post.id);

    this.feedService.toggleImportant(post.id, !post.isImportant).subscribe({
      next: (updated) => {
        this.togglingPostId.set(null);
        this.allCompanyPosts.update((list) =>
          list.map((p) => (p.id === post.id ? { ...p, ...updated } : p))
        );
        this.showToast(
          updated.isImportant
            ? 'Publicación movida a Importantes (permanente).'
            : 'Publicación movida a Publicaciones Recientes (expira en 7 días).',
          'info'
        );
      },
      error: (err) => {
        this.togglingPostId.set(null);
        this.showToast(
          readApiError(err, `Solo puedes tener hasta ${this.MAX_IMPORTANT_POSTS} publicaciones importantes.`),
          'warning'
        );
      }
    });
  }

  handleDeletePost(postId: string): void {
    if (!confirm('¿Deseas eliminar esta publicación de la empresa?')) return;

    this.feedService.deletePost(postId).subscribe({
      next: () => {
        this.allCompanyPosts.update((list) => list.filter((p) => p.id !== postId));
        this.showToast('Publicación eliminada.', 'info');
      },
      error: (err) => {
        this.showToast(readApiError(err, 'No se pudo eliminar la publicación.'), 'error');
      }
    });
  }

  isVideo(url: string): boolean {
    return isVideoUrl(url);
  }

  formatPostDate(value: unknown): string {
    return formatShortDate(value);
  }

  formatExpirationRemaining(expiresAt: unknown): string {
    return formatExpirationRemainingUtil(expiresAt, { fallback: '7 días restantes' });
  }

  postKebabItems(post: FeedPostResponse): KebabMenuItem[] {
    return [
      { id: 'edit', label: 'Editar publicación', icon: 'edit' },
      {
        id: 'pin',
        label: post.isImportant ? 'Quitar de importantes' : 'Destacar publicación',
        icon: 'pin',
        variant: 'warning',
        disabled: this.togglingPostId() === post.id
      },
      { id: 'delete', label: 'Eliminar', icon: 'trash', variant: 'danger' }
    ];
  }

  handlePostKebabAction(actionId: string, post: FeedPostResponse): void {
    if (actionId === 'edit') {
      this.openEditPostModal(post);
    } else if (actionId === 'pin') {
      this.handleToggleImportantPost(post);
    } else if (actionId === 'delete') {
      this.handleDeletePost(post.id);
    }
  }

  showToast(message: string, type: ToastType = 'info'): void {
    this.toastService.show(message, type, 4500);
  }
}