import { Component, DestroyRef, OnInit, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { CommonModule } from '@angular/common';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { Title } from '@angular/platform-browser';
import { AlertModal } from '../../../shared/components/alert-modal/alert-modal';
import { Breadcrumbs, BreadcrumbItem } from '../../../shared/components/breadcrumbs/breadcrumbs';
import { UserAvatar } from '../../../shared/components/user-avatar/user-avatar';
import { ToastService, ToastType } from '../../../core/services/toast.service';
import { ProfileService } from '../../../core/services/profile.service';
import { FeedService } from '../../../core/services/feed.service';
import {
  ConnectionService,
  ConnectionStatusResponse
} from '../../../core/services/connection.service';
import { AuthService } from '../../../core/services/auth.service';
import { DirectoryService } from '../../../core/services/directory.service';
import { RecruiterProfileResponse } from '../../../core/models/profile.model';
import { FeedPostResponse } from '../../../core/models/feed.model';
import { JobOffer } from '../../../core/models/job.model';
import { readApiError } from '../../../core/utils/api-error';
import {
  formatExpirationRemaining as formatExpirationRemainingUtil,
  formatShortDate,
  initials
} from '../../../core/utils/format';
import { isVideoUrl } from '../../../core/utils/file-media';
import { safeExternalHttpUrl } from '../../../core/utils/safe-url';
import { formatUnextTitle } from '../../../core/strategies/unext-title.strategy';

@Component({
  selector: 'app-public-rec-profile',
  standalone: true,
  imports: [CommonModule, RouterLink, AlertModal, Breadcrumbs, UserAvatar],
  templateUrl: './public-rec-profile.html'
})
export class PublicRecProfile implements OnInit {
  private route = inject(ActivatedRoute);
  readonly router = inject(Router);
  private profileService = inject(ProfileService);
  private feedService = inject(FeedService);
  private connectionService = inject(ConnectionService);
  private authService = inject(AuthService);
  private title = inject(Title);
  private destroyRef = inject(DestroyRef);
  private toastService = inject(ToastService);
  readonly directoryService = inject(DirectoryService);

  readonly MAX_IMPORTANT_POSTS = 5;

  isLoading = signal(true);
  isActionLoading = signal(false);
  isFollowing = signal(false);

  // Pestaña activa en la Card 4: Publicaciones Importantes vs Publicaciones Normales
  postsTab = signal<'IMPORTANT' | 'NORMAL'>('IMPORTANT');

  connectionState = signal<ConnectionStatusResponse>({
    targetUserId: '',
    status: 'NONE',
    canConnect: true,
    restrictionReason: null
  });

  isRestrictionModalOpen = signal(false);
  restrictionModalMessage = signal('');

  breadcrumbs = computed<BreadcrumbItem[]>(() => [
    { label: 'Inicio', route: '/feed' },
    { label: 'Mi Red', route: '/directory' },
    { label: this.isLoading() ? 'Cargando empresa...' : (this.profile().companyName || 'Empresa') }
  ]);

  allCompanyPosts = signal<FeedPostResponse[]>([]);
  companyJobs = signal<JobOffer[]>([]);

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
    isVerified: true
  });

  importantPosts = computed(() =>
    this.allCompanyPosts().filter((p) => Boolean(p.isImportant))
  );

  normalPosts = computed(() =>
    this.allCompanyPosts().filter((p) => !p.isImportant)
  );

  companyInitials = computed(() =>
    initials(this.profile().companyName?.trim() || 'Empresa', 'EM')
  );

  safeBannerTitle = computed(() => {
    const custom = this.profile().bannerText?.trim();
    const fallback = this.profile().companyName?.trim() || 'Organización Corporativa';
    const text = custom || fallback;
    return text.length > 35 ? text.slice(0, 35) + '…' : text;
  });

  safeBannerSubtitle = computed(() => {
    const h =
      this.profile().headline?.trim() ||
      (this.profile().industry
        ? `${this.profile().industry} · RUC ${this.profile().ruc}`
        : 'Empresa verificada en Unext');
    return h.length > 65 ? h.slice(0, 65) + '…' : h;
  });

  suggestedPeers = computed(() =>
    this.directoryService.dailyCommunityPeers(this.profile().userId, 6)
  );

  safeWebsiteUrl = computed(() => safeExternalHttpUrl(this.profile().websiteUrl));

  ngOnInit(): void {
    if (!this.authService.getToken()) {
      this.router.navigate(['/login']);
      return;
    }

    this.directoryService.load().subscribe();

    this.route.paramMap.pipe(takeUntilDestroyed(this.destroyRef)).subscribe((params) => {
      const idParam = params.get('id') || '';
      if (!idParam) {
        this.router.navigate(['/feed']);
        return;
      }
      this.loadPublicRecruiter(idParam);
    });
  }

  private loadPublicRecruiter(recruiterId: string): void {
    this.isLoading.set(true);
    this.profileService.getRecruiterPublicProfile(recruiterId).subscribe({
      next: (data: RecruiterProfileResponse) => {
        if (data.userId && data.userId === this.authService.session()?.userId) {
          this.router.navigate(['/profile/me']);
          return;
        }
        this.profile.set(data);
        this.isLoading.set(false);
        this.title.setTitle(formatUnextTitle(data.companyName || 'Perfil de empresa'));

        if (data.id) {
          this.profileService.getRecruiterPublicJobs(data.id).subscribe({
            next: (jobs) => this.companyJobs.set(jobs),
            error: () => this.companyJobs.set([])
          });
        }

        if (data.userId) {
          this.feedService.getPostsByUser(data.userId).subscribe({
            next: (posts) => {
              this.allCompanyPosts.set(posts);
              this.postsTab.set(
                posts.some((p) => p.isImportant) || posts.length === 0 ? 'IMPORTANT' : 'NORMAL'
              );
            },
            error: () => this.allCompanyPosts.set([])
          });

          this.connectionService.getStatusWithUser(data.userId).subscribe({
            next: (state) => this.connectionState.set(state),
            error: () => {}
          });
        }
      },
      error: (err) => {
        this.isLoading.set(false);
        this.showToast(readApiError(err, 'No se encontró el perfil corporativo.'), 'error');
      }
    });
  }

  handleConnectClick(): void {
    const state = this.connectionState();
    const targetUserId = this.profile().userId;
    if (!targetUserId) return;

    if (!state.canConnect) {
      this.restrictionModalMessage.set(
        state.restrictionReason ||
          'Para conectar con esta empresa, primero debes haber postulado a una de sus vacantes activas.'
      );
      this.isRestrictionModalOpen.set(true);
      return;
    }

    this.isActionLoading.set(true);
    this.connectionService.sendRequest(targetUserId).subscribe({
      next: (updated) => {
        this.isActionLoading.set(false);
        this.connectionState.set(updated);
        this.showToast(`Solicitud enviada a ${this.profile().companyName}.`, 'success');
      },
      error: (err) => {
        this.isActionLoading.set(false);
        this.restrictionModalMessage.set(
          readApiError(err, 'No se pudo enviar la solicitud de conexión.')
        );
        this.isRestrictionModalOpen.set(true);
      }
    });
  }

  handleCancelOrRemoveConnection(): void {
    const targetUserId = this.profile().userId;
    if (!targetUserId) return;

    this.isActionLoading.set(true);
    this.connectionService.removeConnection(targetUserId).subscribe({
      next: () => {
        this.isActionLoading.set(false);
        this.connectionState.update((prev) => ({ ...prev, status: 'NONE' }));
        this.showToast('Conexión actualizada.', 'info');
      },
      error: () => this.isActionLoading.set(false)
    });
  }

  handleToggleFollow(): void {
    const targetUserId = this.profile().userId;
    if (!targetUserId) return;

    this.connectionService.toggleFollow(targetUserId).subscribe({
      next: (res) => {
        this.isFollowing.set(res.following);
        this.showToast(
          res.following
            ? `Ahora sigues las novedades de ${this.profile().companyName}.`
            : `Dejaste de seguir a ${this.profile().companyName}.`,
          'info'
        );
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
    return formatExpirationRemainingUtil(expiresAt, {
      fallback: 'Publicación temporal',
      compact: true
    });
  }

  showToast(message: string, type: ToastType = 'info'): void {
    this.toastService.show(message, type, 4000);
  }
}