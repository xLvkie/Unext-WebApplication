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
  InstitutionProfileRequest,
  InstitutionProfileResponse,
  InstitutionProfileUpdate
} from '../../../core/models/profile.model';
import { FeedPostResponse, maxImportantPostsForRole } from '../../../core/models/feed.model';
import { readApiError } from '../../../core/utils/api-error';
import { isVideoUrl, resizeImageFile } from '../../../core/utils/file-media';
import {
  formatExpirationRemaining as formatExpirationRemainingUtil,
  formatShortDate,
  institutionInitials as computeInstitutionInitials
} from '../../../core/utils/format';

export interface EndorsedCompanyItem {
  recruiterId: string;
  companyName: string;
  endorsedAt?: string | number[] | Date;
}

@Component({
  selector: 'app-institution-profile',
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
  templateUrl: './institution-profile.html'
})
export class InstitutionProfile implements OnInit {
  private profileService = inject(ProfileService);
  private feedService = inject(FeedService);
  private authService = inject(AuthService);
  private http = inject(HttpClient);
  readonly directoryService = inject(DirectoryService);
  private toastService = inject(ToastService);
  private router = inject(Router);

  readonly MAX_BANNER_TEXT = 35;
  readonly MAX_DESCRIPTION = 1500;
  readonly MAX_IMPORTANT_POSTS = maxImportantPostsForRole('INSTITUTION');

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

  // Pestaña activa en la Card de Publicaciones Oficiales
  postsTab = signal<'IMPORTANT' | 'NORMAL'>('IMPORTANT');

  effectiveLogoUrl = computed(() => this.profile().logoUrl || this.authService.userAvatarUrl());

  otpCode = '';
  errorMessage = signal<string | null>(null);
  otpErrorMessage = signal<string | null>(null);

  allInstitutionPosts = signal<FeedPostResponse[]>([]);
  endorsedCompanies = signal<EndorsedCompanyItem[]>([]);

  otpDigits: string[] = ['', '', '', '', '', ''];
  isResendingOtp = signal(false);

  stats = signal({
    totalVerifiedStudents: 0,
    totalHiredStudents: 0,
    totalActiveAgreements: 0,
    totalEndorsedCompanies: 0,
    employabilityRate: 0,
    pendingStudents: 0,
    pendingSkills: 0
  });

  profile = signal<InstitutionProfileResponse>({
    id: '',
    userId: '',
    name: '',
    domain: '',
    logoUrl: null,
    bannerUrl: null,
    bannerText: null,
    description: null,
    isVerified: false,
    pendingVerificationCode: null
  });

  form = {
    institutionName: '',
    domain: '',
    logoUrl: '',
    bannerUrl: '',
    bannerText: '',
    description: ''
  };

  importantPosts = computed(() =>
    this.allInstitutionPosts().filter((p) => Boolean(p.isImportant))
  );

  normalPosts = computed(() =>
    this.allInstitutionPosts().filter((p) => !p.isImportant)
  );

  institutionInitials = computed(() =>
    computeInstitutionInitials(this.profile().name?.trim() || 'Institución')
  );

  safeDomain = computed(() => {
    const d = this.profile().domain?.trim();
    return d ? (d.startsWith('http') ? d : `www.${d}`) : 'portal.edu.pe';
  });

  safeBannerTitle = computed(() => {
    const custom = this.profile().bannerText?.trim();
    const fallback = this.profile().name?.trim() || 'Portal Institucional';
    const text = custom || fallback;
    return text.length > this.MAX_BANNER_TEXT ? text.slice(0, this.MAX_BANNER_TEXT) + '…' : text;
  });

  safeBannerSubtitle = computed(() => {
    const d = this.profile().domain?.trim();
    return d
      ? `Institución Educativa Oficial · Dominio @${d}`
      : 'Educación Superior y Acreditación Académica en Unext';
  });

  suggestedPeers = computed(() =>
    this.directoryService.dailyCommunityPeers(this.profile().userId, 6)
  );
  
  ngOnInit(): void {
    if (!this.authService.getToken()) {
      this.router.navigate(['/login']);
      return;
    }

    this.directoryService.load().subscribe();
    this.loadMyInstitutionProfile();
  }

  loadMyInstitutionProfile(): void {
    this.isLoading.set(true);
    this.profileService.getMyInstitutionProfile().subscribe({
      next: (data) => {
        this.profile.set(data);
        this.syncFormWithProfile(data);
        this.isLoading.set(false);

        if (!data.name || !data.domain) {
          this.isFirstTimeOnboarding.set(true);
          this.isEditModalOpen.set(true);
        } else {
          this.isFirstTimeOnboarding.set(false);
          this.authService.markProfileAsCompleted();

          // Si aún no está verificada por OTP, abrimos automáticamente el modal con el código de seguridad
          if (!data.isVerified) {
            this.otpCode =
              data.pendingVerificationCode ||
              sessionStorage.getItem(`unext_inst_otp_${data.userId || 'me'}`) ||
              '';
            this.isOtpModalOpen.set(true);
          }
        }

        if (data.userId) {
          this.loadInstitutionPosts(data.userId);
        }
        this.loadInstitutionSummaryData();
      },
      error: () => {
        this.isLoading.set(false);
        this.isFirstTimeOnboarding.set(true);
        this.isEditModalOpen.set(true);
      }
    });
  }

  private syncFormWithProfile(p: InstitutionProfileResponse): void {
    this.form = {
      institutionName: p.name || '',
      domain: p.domain || '',
      logoUrl: p.logoUrl || '',
      bannerUrl: p.bannerUrl || '',
      bannerText: (p.bannerText || '').slice(0, this.MAX_BANNER_TEXT),
      description: (p.description || '').slice(0, this.MAX_DESCRIPTION)
    };
  }

  private loadInstitutionPosts(userId: string): void {
    this.feedService.getPostsByUser(userId).subscribe({
      next: (posts) => this.allInstitutionPosts.set(posts),
      error: () => this.allInstitutionPosts.set([])
    });
  }

  private loadInstitutionSummaryData(): void {
    this.http.get<any>(`${environment.apiUrl}/institution/dashboard/stats`).subscribe({
      next: (s) => {
        if (s) {
          this.stats.update((prev) => ({
            ...prev,
            totalVerifiedStudents: s.totalVerifiedStudents ?? 0,
            totalHiredStudents: s.totalHiredStudents ?? 0,
            totalActiveAgreements: s.totalActiveAgreements ?? 0,
            totalEndorsedCompanies: s.totalEndorsedCompanies ?? 0,
            employabilityRate: s.employabilityRate ?? 0
          }));
        }
      },
      error: () => {}
    });

    this.http.get<any[]>(`${environment.apiUrl}/institution/students/pending`).subscribe({
      next: (list) =>
        this.stats.update((prev) => ({ ...prev, pendingStudents: (list || []).length })),
      error: () => {}
    });

    this.http.get<any[]>(`${environment.apiUrl}/institution/validations/pending`).subscribe({
      next: (list) =>
        this.stats.update((prev) => ({ ...prev, pendingSkills: (list || []).length })),
      error: () => {}
    });

    this.http.get<EndorsedCompanyItem[]>(`${environment.apiUrl}/institution/companies/endorsed`).subscribe({
      next: (list) => this.endorsedCompanies.set(list || []),
      error: () => this.endorsedCompanies.set([])
    });
  }

  // Subida y redimensionado de Escudo/Logo (400x400) y Portada (1584x396)
  onLogoSelected(event: Event): void {
    const file = (event.target as HTMLInputElement).files?.[0];
    if (!file || !file.type.startsWith('image/')) return;

    resizeImageFile(file, 400, 400)
      .then((dataUrl) => {
        this.form.logoUrl = dataUrl;
        if (!this.isFirstTimeOnboarding()) {
          this.quickSavePatch({ logoUrl: dataUrl }, 'Escudo institucional actualizado.');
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
            'Portada institucional redimensionada (1584×396 px) y guardada.'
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
      this.quickSavePatch({ bannerUrl: '' }, 'Se restauró la portada institucional autogenerada.');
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

  private quickSavePatch(patch: InstitutionProfileUpdate, successMsg: string): void {
    this.profileService.updateMyInstitutionProfile(patch).subscribe({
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
    const name = this.form.institutionName.trim();
    const cleanDomain = this.form.domain
      .trim()
      .toLowerCase()
      .replace(/^https?:\/\//i, '')
      .replace(/^www\./i, '')
      .split('/')[0]
      .trim();

    const wasFirstTime = this.isFirstTimeOnboarding();

    if (!name || !cleanDomain) {
      this.errorMessage.set('El nombre de la institución y el dominio oficial son obligatorios (*).');
      return;
    }

    if (!cleanDomain.includes('.') || cleanDomain.length < 4) {
      this.errorMessage.set('Ingresa un dominio educativo válido (ej. upc.edu.pe, pucp.edu.pe).');
      return;
    }

    this.isSaving.set(true);
    this.errorMessage.set(null);

    const updatePayload: InstitutionProfileUpdate = {
      name,
      domain: cleanDomain,
      logoUrl: this.form.logoUrl || undefined,
      bannerUrl: this.form.bannerUrl || undefined,
      bannerText: this.form.bannerText?.trim().slice(0, this.MAX_BANNER_TEXT) || undefined,
      description: this.form.description?.trim().slice(0, this.MAX_DESCRIPTION) || undefined
    };

    if (wasFirstTime) {
      const createPayload: InstitutionProfileRequest = {
        institutionName: name,
        domain: cleanDomain
      };

      this.profileService.createInstitutionProfile(createPayload).subscribe({
        next: (responseText) => {
          const otpMatch = (responseText || '').match(/\d{6}/);
          if (otpMatch) {
            this.otpCode = otpMatch[0];
            sessionStorage.setItem(`unext_inst_otp_${this.profile().userId || 'me'}`, this.otpCode);
          }

          // Guardamos también logo, banner y descripción si los completó en el mismo paso
          this.profileService.updateMyInstitutionProfile(updatePayload).subscribe({
            next: (saved) => this.finishOnboarding(saved),
            error: () => this.finishOnboarding()
          });
        },
        error: (err) => {
          this.isSaving.set(false);
          this.errorMessage.set(
            readApiError(err, 'No se pudo registrar la institución. Verifica que el dominio no esté duplicado.')
          );
        }
      });
    } else {
      this.profileService.updateMyInstitutionProfile(updatePayload).subscribe({
        next: (saved) => {
          this.isSaving.set(false);
          this.profile.set(saved);
          this.syncFormWithProfile(saved);
          this.isEditModalOpen.set(false);
          this.showToast('¡Perfil institucional actualizado exitosamente!', 'success');
        },
        error: (err) => {
          this.isSaving.set(false);
          this.errorMessage.set(readApiError(err, 'No se pudieron guardar los cambios.'));
        }
      });
    }
  }

  private finishOnboarding(saved?: InstitutionProfileResponse): void {
    this.isSaving.set(false);
    this.isFirstTimeOnboarding.set(false);
    this.isEditModalOpen.set(false);
    this.authService.markProfileAsCompleted();

    if (saved) {
      this.profile.set(saved);
      this.syncFormWithProfile(saved);
      if (!saved.isVerified) {
        this.otpCode = saved.pendingVerificationCode || this.otpCode;
        this.isOtpModalOpen.set(true);
      }
    } else {
      this.loadMyInstitutionProfile();
    }

    this.showToast(
      'Perfil institucional creado. Ingresa el código de seguridad OTP para acreditar tu dominio.',
      'info'
    );
  }

  // Verificación Institucional por Código OTP
  openOtpModal(): void {
    this.otpErrorMessage.set(null);
    const currentCode = (this.profile().pendingVerificationCode || '').trim();
    if (currentCode.length === 6) {
      this.otpCode = currentCode;
      this.otpDigits = currentCode.split('');
    } else {
      this.otpDigits = ['', '', '', '', '', ''];
      this.otpCode = '';
      // Si por alguna razón aún no tenía código en memoria, lo solicitamos al backend automáticamente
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

  // Manejo de Publicaciones Importantes vs Normales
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
    this.allInstitutionPosts.update((list) => [created, ...list]);
    this.postsTab.set(created.isImportant ? 'IMPORTANT' : 'NORMAL');
    this.showToast(
      created.isImportant
        ? 'Comunicado importante fijado en tu perfil y en el feed.'
        : 'Comunicado publicado (activo por 7 días).',
      'success'
    );
  }

  onPostUpdated(updated: FeedPostResponse): void {
    this.allInstitutionPosts.update((list) =>
      list.map((p) => (p.id === updated.id ? { ...p, ...updated } : p))
    );
    this.postsTab.set(updated.isImportant ? 'IMPORTANT' : 'NORMAL');
    this.showToast('Comunicado actualizado correctamente.', 'success');
  }

  handleToggleImportantPost(post: FeedPostResponse): void {
    if (this.togglingPostId()) return;
    this.togglingPostId.set(post.id);

    this.feedService.toggleImportant(post.id, !post.isImportant).subscribe({
      next: (updated) => {
        this.togglingPostId.set(null);
        this.allInstitutionPosts.update((list) =>
          list.map((p) => (p.id === post.id ? { ...p, ...updated } : p))
        );
        this.showToast(
          updated.isImportant
            ? 'Comunicado fijado en Comunicados Importantes (permanente).'
            : 'Comunicado movido a Publicaciones Recientes (expira en 7 días).',
          'info'
        );
      },
      error: (err) => {
        this.togglingPostId.set(null);
        this.showToast(
          readApiError(err, `Solo puedes fijar hasta ${this.MAX_IMPORTANT_POSTS} publicaciones importantes.`),
          'warning'
        );
      }
    });
  }

  handleDeletePost(postId: string): void {
    if (!confirm('¿Deseas eliminar esta publicación institucional?')) return;

    this.feedService.deletePost(postId).subscribe({
      next: () => {
        this.allInstitutionPosts.update((list) => list.filter((p) => p.id !== postId));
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
      { id: 'edit', label: 'Editar comunicado', icon: 'edit' },
      {
        id: 'pin',
        label: post.isImportant ? 'Quitar de importantes' : 'Destacar comunicado',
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