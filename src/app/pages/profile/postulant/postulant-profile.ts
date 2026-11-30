import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { AlertModal } from '../../../shared/components/alert-modal/alert-modal';
import { ProfileSkillsCard } from '../../../shared/components/profile-skills-card/profile-skills-card';
import { ProfileCvCard } from '../../../shared/components/profile-cv-card/profile-cv-card';
import { BioOptimizerButton } from '../../../shared/components/bio-optimizer-button/bio-optimizer-button';
import { CreatePostModal } from '../../../shared/components/create-post-modal/create-post-modal';
import { UserAvatar } from '../../../shared/components/user-avatar/user-avatar';
import { KebabMenu, KebabMenuItem } from '../../../shared/components/kebab-menu/kebab-menu';
import { ToastService, ToastType } from '../../../core/services/toast.service';
import { ProfileService } from '../../../core/services/profile.service';
import { ValidationService } from '../../../core/services/validation.service';
import { AuthService } from '../../../core/services/auth.service';
import { DirectoryService } from '../../../core/services/directory.service';
import {
  formatExpirationRemaining as formatExpirationRemainingUtil,
  formatShortDate,
  institutionInitials as computeInstitutionInitials
} from '../../../core/utils/format';
import {
  InstitutionSummary,
  PostulantProfileRequest,
  PostulantProfileResponse,
  StudentSkillRequest,
  StudentSkillResponse
} from '../../../core/models/profile.model';
import {
  AcademicVerificationRequest,
  SkillValidationResponse
} from '../../../core/models/validation.model';
import { readApiError } from '../../../core/utils/api-error';
import { isVideoUrl, readFileAsDataUrl, resizeImageFile } from '../../../core/utils/file-media';
import { isSafeDownloadUrl } from '../../../core/utils/safe-url';
import { FeedService } from '../../../core/services/feed.service';
import { FeedPostResponse, maxImportantPostsForRole } from '../../../core/models/feed.model';

@Component({
  selector: 'app-postulant-profile',
  standalone: true,
  imports: [
    CommonModule,
    FormsModule,
    RouterLink,
    AlertModal,
    ProfileSkillsCard,
    ProfileCvCard,
    BioOptimizerButton,
    CreatePostModal,
    UserAvatar,
    KebabMenu
  ],
  templateUrl: './postulant-profile.html'
})
export class PostulantProfile implements OnInit {
  private profileService = inject(ProfileService);
  private validationService = inject(ValidationService);
  private authService = inject(AuthService);
  readonly directoryService = inject(DirectoryService);
  private router = inject(Router);
  private feedService = inject(FeedService);
  private toastService = inject(ToastService);

  readonly MAX_HEADLINE = 120;
  readonly MAX_BANNER_TEXT = 35;
  readonly MAX_BIO = 1000;
  readonly MAX_TOP_SKILLS = 3;
  readonly MAX_IMPORTANT_POSTS = maxImportantPostsForRole('POSTULANT');

  isLoading = signal(true);
  isSaving = signal(false);
  isFirstTimeOnboarding = signal(false);

  // Pestaña activa en la Card 5 de Publicaciones (Importantes vs Normales)
  postsTab = signal<'IMPORTANT' | 'NORMAL'>('IMPORTANT');
  allMyPosts = signal<FeedPostResponse[]>([]);
  isPostModalOpen = signal(false);
  editingPost = signal<FeedPostResponse | null>(null);
  togglingPostId = signal<string | null>(null);

  effectiveAvatarUrl = computed(() => this.profile().avatarUrl || this.authService.userAvatarUrl());

  importantPosts = computed(() =>
    this.allMyPosts().filter((p) => Boolean(p.isImportant))
  );

  normalPosts = computed(() =>
    this.allMyPosts().filter((p) => !p.isImportant)
  );

  // Modales
  isEditModalOpen = signal(false);
  isSkillModalOpen = signal(false);
  isBannerModalOpen = signal(false);
  isAcademicModalOpen = signal(false);
  isValidateSkillModalOpen = signal(false);
  isUnverifiedWarningModalOpen = signal(false);

  errorMessage = signal<string | null>(null);
  academicError = signal<string | null>(null);
  skillValidationError = signal<string | null>(null);

  institutions = signal<InstitutionSummary[]>([]);
  validations = signal<SkillValidationResponse[]>([]);

  profile = signal<PostulantProfileResponse>({
    id: '',
    userId: '',
    firstName: '',
    lastName: '',
    skills: []
  });

  form: PostulantProfileRequest = {
    firstName: '',
    lastName: '',
    headline: '',
    bio: '',
    bannerText: '',
    avatarUrl: '',
    bannerUrl: '',
    cvUrl: '',
    cvFileName: '',
    cvFileSize: ''
  };

  academicForm: AcademicVerificationRequest = {
    institutionProfileId: '',
    academicStatus: 'STUDENT',
    institutionalEmail: '',
    studentCode: '',
    career: '',
    currentCycle: 6,
    academicEvidenceUrl: '',
    academicEvidenceName: ''
  };

  skillValidationForm = {
    technicalSkillId: '',
    evidenceUrl: '',
    evidenceFileName: ''
  };

  newSkill: StudentSkillRequest = {
    name: '',
    masteryLevel: 'INTERMEDIO',
    isTopSkill: false
  };

  fullName = computed(() => {
    const f = this.profile().firstName?.trim();
    const l = this.profile().lastName?.trim();
    return f || l ? `${f} ${l}`.trim() : 'Nuevo Postulante';
  });

  initials = computed(() => {
    const f = this.profile().firstName?.charAt(0) || '';
    const l = this.profile().lastName?.charAt(0) || '';
    return (f + l).toUpperCase() || 'U';
  });

  institutionInitials = computed(() =>
    computeInstitutionInitials(this.profile().institutionName || 'Universidad')
  );

  hasPendingAcademicRequest = computed(
    () => !!this.profile().institutionProfile && !this.profile().isInstitutionVerified
  );

  topSkills = computed(() =>
    (this.profile().skills || []).filter((s) => Boolean(s.isTopSkill)).slice(0, this.MAX_TOP_SKILLS)
  );

  topSkillsCount = computed(
    () => (this.profile().skills || []).filter((s) => Boolean(s.isTopSkill)).length
  );

  canAddMoreTopSkills = computed(() => this.topSkillsCount() < this.MAX_TOP_SKILLS);

  safeBannerTitle = computed(() => {
    const custom = this.profile().bannerText?.trim();
    const fallback = this.profile().career?.trim() || this.fullName();
    const text = custom || fallback;
    return text.length > this.MAX_BANNER_TEXT ? text.slice(0, this.MAX_BANNER_TEXT) + '…' : text;
  });

  safeBannerSubtitle = computed(() => {
    const h = this.profile().headline?.trim() || 'Talento profesional en Unext';
    return h.length > 65 ? h.slice(0, 65) + '…' : h;
  });

  // Límite de 6 usuarios de la comunidad que se actualizan cada día
  suggestedPeers = computed(() =>
    this.directoryService.dailyCommunityPeers(this.profile().userId, 6)
  );

  ngOnInit(): void {
    if (!this.authService.getToken()) {
      this.router.navigate(['/login']);
      return;
    }

    this.directoryService.load().subscribe();
    this.loadInstitutions();
    this.loadMyProfile();
    this.loadMyValidations();
  }

  loadInstitutions(): void {
    this.profileService.getInstitutionsDirectory().subscribe({
      next: (list) => {
        this.institutions.set(list);
        if (list.length > 0 && !this.academicForm.institutionProfileId) {
          this.academicForm.institutionProfileId = list[0].id;
        }
      }
    });
  }

  loadMyValidations(): void {
    this.validationService.getMyValidations().subscribe({
      next: (list) => this.validations.set(list)
    });
  }

  loadMyProfile(): void {
    this.isLoading.set(true);
    this.profileService.getMyPostulantProfile().subscribe({
      next: (data) => {
        this.profile.set(data);
        this.syncFormWithProfile(data);
        this.isLoading.set(false);

        if (!data.firstName || !data.lastName) {
          this.isFirstTimeOnboarding.set(true);
          this.isEditModalOpen.set(true);
        } else {
          this.isFirstTimeOnboarding.set(false);
          this.authService.markProfileAsCompleted();
        }

        if (data.userId) {
          try {
            if (data.id) {
              localStorage.setItem(
                `unext_postulant_${data.id}`,
                JSON.stringify({
                  studentCode: data.studentCode,
                  career: data.career,
                  currentCycle: data.currentCycle,
                  institutionalEmail: data.institutionalEmail,
                  academicStatus: data.academicStatus
                })
              );
            }
            localStorage.setItem(
              'unext_last_academic_req',
              JSON.stringify({
                studentCode: data.studentCode,
                career: data.career,
                currentCycle: data.currentCycle,
                institutionalEmail: data.institutionalEmail,
                academicStatus: data.academicStatus
              })
            );
          } catch {}

          this.feedService.getPostsByUser(data.userId).subscribe({
            next: (posts) => this.allMyPosts.set(posts),
            error: () => this.allMyPosts.set([])
          });
        }
      },
      error: () => {
        this.isLoading.set(false);
        this.isFirstTimeOnboarding.set(true);
        this.isEditModalOpen.set(true);
      }
    });
  }

  private syncFormWithProfile(p: PostulantProfileResponse): void {
    this.form = {
      firstName: p.firstName || '',
      lastName: p.lastName || '',
      headline: (p.headline || '').slice(0, this.MAX_HEADLINE),
      bio: (p.bio || '').slice(0, this.MAX_BIO),
      bannerText: (p.bannerText || '').slice(0, this.MAX_BANNER_TEXT),
      avatarUrl: p.avatarUrl || '',
      bannerUrl: p.bannerUrl || '',
      cvUrl: p.cvUrl || '',
      cvFileName: p.cvFileName || '',
      cvFileSize: p.cvFileSize || ''
    };

    this.academicForm = {
      institutionProfileId: p.institutionProfile || this.institutions()[0]?.id || '',
      academicStatus: p.academicStatus === 'GRADUATE' ? 'GRADUATE' : 'STUDENT',
      institutionalEmail: p.institutionalEmail || '',
      studentCode: p.studentCode || '',
      career: p.career || '',
      currentCycle: p.currentCycle || 6,
      academicEvidenceUrl: p.academicEvidenceUrl || '',
      academicEvidenceName: p.academicEvidenceName || ''
    };
  }

  openAcademicVerificationModal(): void {
    this.syncFormWithProfile(this.profile());
    this.academicError.set(null);
    this.isAcademicModalOpen.set(true);
  }

  onAcademicEvidenceSelected(event: Event): void {
    const file = (event.target as HTMLInputElement).files?.[0];
    if (!file) return;

    if (file.size > 5 * 1024 * 1024) {
      this.academicError.set('El documento de sustento no debe superar los 5 MB.');
      return;
    }

    readFileAsDataUrl(file, ['pdf', 'png', 'jpeg', 'webp'])
      .then(({ dataUrl, fileName }) => {
        this.academicForm.academicEvidenceUrl = dataUrl;
        this.academicForm.academicEvidenceName = fileName;
      })
      .catch((err) => {
        this.academicError.set(
          err instanceof Error ? err.message : 'No se pudo leer el documento adjuntado.'
        );
      });
  }

  submitAcademicVerification(): void {
    this.academicError.set(null);

    if (!this.academicForm.institutionProfileId) {
      this.academicError.set('Debes seleccionar una institución educativa registrada.');
      return;
    }

    if (this.academicForm.academicStatus === 'STUDENT') {
      if (
        !this.academicForm.institutionalEmail?.trim() ||
        !this.academicForm.studentCode?.trim() ||
        !this.academicForm.career?.trim()
      ) {
        this.academicError.set(
          'Para estudiantes activos, completa tu correo institucional, código de alumno y carrera.'
        );
        return;
      }
    } else if (!this.academicForm.academicEvidenceUrl?.trim()) {
      this.academicError.set('Por favor adjunta tu constancia de egreso o documento de sustento.');
      return;
    }

    this.isSaving.set(true);
    this.validationService.requestAcademicVerification(this.academicForm).subscribe({
      next: () => {
        try {
          const profileId = this.profile()?.id;
          if (profileId) {
            localStorage.setItem(`unext_academic_req_${profileId}`, JSON.stringify(this.academicForm));
            localStorage.setItem(
              `unext_postulant_${profileId}`,
              JSON.stringify({
                studentCode: this.academicForm.studentCode,
                career: this.academicForm.career,
                currentCycle: this.academicForm.currentCycle,
                institutionalEmail: this.academicForm.institutionalEmail,
                academicStatus: this.academicForm.academicStatus
              })
            );
          }
          localStorage.setItem('unext_last_academic_req', JSON.stringify(this.academicForm));
        } catch {}

        this.isSaving.set(false);
        this.isAcademicModalOpen.set(false);
        this.loadMyProfile();
        this.showToast(
          'Solicitud de verificación enviada. El sistema ha notificado a tu institución educativa.',
          'success'
        );
      },
      error: (err) => {
        this.isSaving.set(false);
        this.academicError.set(readApiError(err, 'No se pudo enviar la solicitud académica.'));
      }
    });
  }

  openSkillValidationFlow(skill?: StudentSkillResponse): void {
    if (!this.profile().isInstitutionVerified) {
      this.isUnverifiedWarningModalOpen.set(true);
      return;
    }

    const available = (this.profile().skills || []).filter((s) => !s.isValidatedByInstitution);
    this.skillValidationForm = {
      technicalSkillId: skill?.id || available[0]?.id || '',
      evidenceUrl: '',
      evidenceFileName: ''
    };
    this.skillValidationError.set(null);
    this.isValidateSkillModalOpen.set(true);
  }

  onSkillEvidenceFileSelected(event: Event): void {
    const file = (event.target as HTMLInputElement).files?.[0];
    if (!file) return;
    readFileAsDataUrl(file, ['pdf', 'png', 'jpeg', 'webp'])
      .then(({ dataUrl, fileName }) => {
        this.skillValidationForm.evidenceUrl = dataUrl;
        this.skillValidationForm.evidenceFileName = fileName;
      })
      .catch((err) => {
        this.skillValidationError.set(
          err instanceof Error ? err.message : 'No se pudo leer el archivo de evidencia.'
        );
      });
  }

  submitSkillValidationRequest(): void {
    if (!this.skillValidationForm.technicalSkillId) {
      this.skillValidationError.set('Selecciona la habilidad que deseas validar.');
      return;
    }
    if (!this.skillValidationForm.evidenceUrl.trim()) {
      this.skillValidationError.set('Ingresa un enlace o adjunta un archivo de evidencia.');
      return;
    }

    const instId = this.profile().institutionProfile;
    if (!instId) return;

    this.isSaving.set(true);
    this.validationService
      .requestSkillValidation({
        institutionProfileId: instId,
        technicalSkillId: this.skillValidationForm.technicalSkillId,
        evidenceUrl: this.skillValidationForm.evidenceUrl.trim()
      })
      .subscribe({
        next: (created) => {
          this.isSaving.set(false);
          this.validations.update((prev) => [created, ...prev]);
          this.isValidateSkillModalOpen.set(false);
          this.showToast(
            'Solicitud enviada. El sistema notificará a tu institución para evaluar tu competencia.',
            'success'
          );
        },
        error: (err) => {
          this.isSaving.set(false);
          this.skillValidationError.set(readApiError(err, 'No se pudo enviar la solicitud.'));
        }
      });
  }

  onAvatarSelected(event: Event): void {
    const file = (event.target as HTMLInputElement).files?.[0];
    if (!file || !file.type.startsWith('image/')) return;

    resizeImageFile(file, 400, 400)
      .then((dataUrl) => {
        this.form.avatarUrl = dataUrl;
        if (!this.isFirstTimeOnboarding()) {
          this.quickSavePatch({ avatarUrl: dataUrl }, 'Foto de perfil actualizada.');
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
            'Banner redimensionado (1584×396 px) y guardado.'
          );
          this.isBannerModalOpen.set(false);
        }
      })
      .catch((err) => {
        this.showToast(
          err instanceof Error ? err.message : 'No se pudo procesar la imagen de portada.',
          'error'
        );
      });
  }

  removeCustomBanner(): void {
    this.form.bannerUrl = '';
    if (!this.isFirstTimeOnboarding()) {
      this.quickSavePatch({ bannerUrl: '' }, 'Se restauró el banner autogenerado.');
      this.isBannerModalOpen.set(false);
    }
  }

  saveBannerSettings(): void {
    const cleanText = (this.form.bannerText || '').trim().slice(0, this.MAX_BANNER_TEXT);
    this.quickSavePatch(
      { bannerText: cleanText, bannerUrl: this.form.bannerUrl },
      'Configuración del banner actualizada.'
    );
    this.isBannerModalOpen.set(false);
  }

  onCvSelected(event: Event): void {
    const file = (event.target as HTMLInputElement).files?.[0];
    if (!file) return;

    if (!/\.(pdf|doc|docx)$/i.test(file.name)) {
      this.showToast('Sube únicamente archivos PDF, DOC o DOCX.', 'error');
      return;
    }

    if (file.size > 5 * 1024 * 1024) {
      this.showToast('El archivo supera el límite máximo de 5 MB.', 'error');
      return;
    }

    readFileAsDataUrl(file, ['pdf', 'doc', 'docx'])
      .then(({ dataUrl, fileName, fileSizeLabel }) => {
        this.form.cvUrl = dataUrl;
        this.form.cvFileName = fileName;
        this.form.cvFileSize = fileSizeLabel;

        if (!this.isFirstTimeOnboarding()) {
          this.quickSavePatch(
            { cvUrl: dataUrl, cvFileName: fileName, cvFileSize: fileSizeLabel },
            'Currículum actualizado correctamente.'
          );
        }
      })
      .catch((err) => {
        this.showToast(
          err instanceof Error ? err.message : 'No se pudo leer el archivo de CV.',
          'error'
        );
      });
  }

  downloadOrOpenCv(): void {
    const url = this.profile().cvUrl;
    if (!url) return;
    if (!isSafeDownloadUrl(url)) {
      this.showToast('El archivo de CV no es seguro para descargar.', 'error');
      return;
    }
    const link = document.createElement('a');
    link.href = url.trim();
    link.download = this.profile().cvFileName || `CV-${this.fullName()}.pdf`;
    link.click();
  }

  removeCv(): void {
    this.form.cvUrl = '';
    this.form.cvFileName = '';
    this.form.cvFileSize = '';
    if (!this.isFirstTimeOnboarding()) {
      this.quickSavePatch(
        { cvUrl: '', cvFileName: '', cvFileSize: '' },
        'Currículum eliminado de tu perfil.'
      );
    }
  }

  private quickSavePatch(patch: Partial<PostulantProfileRequest>, successMsg: string): void {
    this.profileService.updatePostulantProfile(patch).subscribe({
      next: (saved) => {
        this.profile.set({ ...saved, skills: saved.skills || this.profile().skills || [] });
        this.syncFormWithProfile(this.profile());
        this.showToast(successMsg, 'success');
      },
      error: (err) => {
        this.showToast(
          readApiError(err, 'No se pudieron guardar los cambios en tu perfil.'),
          'error'
        );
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
    const first = this.form.firstName.trim();
    const last = this.form.lastName.trim();

    if (!first || !last) {
      this.errorMessage.set('El nombre y los apellidos son obligatorios (*).');
      return;
    }

    this.isSaving.set(true);
    this.errorMessage.set(null);

    const payload: PostulantProfileRequest = {
      firstName: first,
      lastName: last,
      headline:
        this.form.headline?.trim().slice(0, this.MAX_HEADLINE) ||
        'Profesional en búsqueda de oportunidades en Unext',
      bio: this.form.bio?.trim().slice(0, this.MAX_BIO) || undefined,
      bannerText: this.form.bannerText?.trim().slice(0, this.MAX_BANNER_TEXT) || undefined,
      avatarUrl: this.form.avatarUrl || undefined,
      bannerUrl: this.form.bannerUrl || undefined,
      cvUrl: this.form.cvUrl || undefined,
      cvFileName: this.form.cvFileName || undefined,
      cvFileSize: this.form.cvFileSize || undefined
    };

    const request$ = this.isFirstTimeOnboarding()
      ? this.profileService.createPostulantProfile(payload)
      : this.profileService.updatePostulantProfile(payload);

    request$.subscribe({
      next: (saved) => {
        this.isSaving.set(false);
        this.profile.set({ ...saved, skills: saved.skills || this.profile().skills || [] });
        this.authService.markProfileAsCompleted();
        this.isFirstTimeOnboarding.set(false);
        this.isEditModalOpen.set(false);
        this.showToast('¡Presentación guardada exitosamente!', 'success');
      },
      error: (err) => {
        this.isSaving.set(false);
        this.errorMessage.set(readApiError(err, 'No se pudo guardar tu perfil.'));
      }
    });
  }

  openSkillModal(): void {
    this.newSkill = { name: '', masteryLevel: 'INTERMEDIO', isTopSkill: false };
    this.isSkillModalOpen.set(true);
  }

  handleAddSkill(): void {
    if (!this.newSkill.name.trim()) return;

    if (this.newSkill.isTopSkill && !this.canAddMoreTopSkills()) {
      this.showToast('Solo puedes elegir un máximo de 3 aptitudes principales.', 'warning');
      return;
    }

    this.profileService
      .addSkill({
        name: this.newSkill.name.trim(),
        masteryLevel: this.newSkill.masteryLevel,
        isTopSkill: Boolean(this.newSkill.isTopSkill)
      })
      .subscribe({
        next: (created) => {
          this.profile.update((p) => ({
            ...p,
            skills: [...(p.skills || []), created]
          }));
          this.isSkillModalOpen.set(false);
          this.showToast('Habilidad agregada a tu perfil.', 'success');
        },
        error: (err) => {
          this.showToast(readApiError(err, 'No se pudo añadir la habilidad.'), 'error');
        }
      });
  }

  handleToggleTopSkill(skill: StudentSkillResponse): void {
    const nextState = !skill.isTopSkill;

    if (nextState && !this.canAddMoreTopSkills()) {
      this.showToast(
        'Ya alcanzaste el límite de 3 aptitudes principales. Desmarca una primero.',
        'warning'
      );
      return;
    }

    this.profileService.updateSkill(skill.id, { isTopSkill: nextState }).subscribe({
      next: (updated) => {
        this.profile.update((p) => ({
          ...p,
          skills: (p.skills || []).map((s) => (s.id === skill.id ? updated : s))
        }));
        this.showToast(
          nextState
            ? `"${skill.name}" fijada como aptitud principal (${this.topSkillsCount()}/3).`
            : `"${skill.name}" removida de aptitudes principales.`,
          'info'
        );
      },
      error: (err) => {
        this.showToast(readApiError(err, 'No se pudo actualizar la aptitud.'), 'error');
      }
    });
  }

  handleDeleteSkill(skillId: string): void {
    this.profileService.deleteSkill(skillId).subscribe({
      next: () => {
        this.profile.update((p) => ({
          ...p,
          skills: (p.skills || []).filter((s) => s.id !== skillId)
        }));
        this.showToast('Habilidad eliminada.', 'info');
      },
      error: (err) => {
        this.showToast(readApiError(err, 'No se pudo eliminar la habilidad.'), 'error');
      }
    });
  }

  // Gestión de Publicaciones Importantes vs Normales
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
    this.allMyPosts.update((list) => [created, ...list]);
    this.postsTab.set(created.isImportant ? 'IMPORTANT' : 'NORMAL');
    this.showToast(
      created.isImportant
        ? 'Publicación importante fijada en tu perfil y en el feed.'
        : 'Publicación compartida (activa por 7 días).',
      'success'
    );
  }

  onPostUpdated(updated: FeedPostResponse): void {
    this.allMyPosts.update((list) =>
      list.map((p) => (p.id === updated.id ? { ...p, ...updated } : p))
    );
    this.postsTab.set(updated.isImportant ? 'IMPORTANT' : 'NORMAL');
    this.showToast('Publicación actualizada correctamente.', 'success');
  }

  handleToggleImportantPost(post: FeedPostResponse): void {
    if (this.togglingPostId()) return;
    this.togglingPostId.set(post.id);

    this.feedService.toggleImportant(post.id, !post.isImportant).subscribe({
      next: (updated) => {
        this.togglingPostId.set(null);
        this.allMyPosts.update((list) =>
          list.map((p) => (p.id === post.id ? { ...p, ...updated } : p))
        );
        this.showToast(
          updated.isImportant
            ? 'Publicación fijada en Importantes (permanente).'
            : 'Publicación movida a Publicaciones Recientes (expira en 7 días).',
          'info'
        );
      },
      error: (err) => {
        this.togglingPostId.set(null);
        this.showToast(
          readApiError(
            err,
            `Solo puedes destacar hasta ${this.MAX_IMPORTANT_POSTS} publicaciones importantes.`
          ),
          'warning'
        );
      }
    });
  }

  handleDeletePost(postId: string): void {
    if (!confirm('¿Deseas eliminar esta publicación de tu perfil?')) return;

    this.feedService.deletePost(postId).subscribe({
      next: () => {
        this.allMyPosts.update((list) => list.filter((p) => p.id !== postId));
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