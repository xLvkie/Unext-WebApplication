import { CommonModule } from '@angular/common';
import {
  Component,
  DestroyRef,
  ElementRef,
  HostListener,
  computed,
  effect,
  inject,
  input,
  output,
  signal,
  untracked
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import { NavigationEnd, Router, RouterLink, RouterLinkActive } from '@angular/router';
import { filter } from 'rxjs';
import { UserRole } from '../../../core/models/auth.model';
import { AgentService } from '../../../core/services/agent.service';
import { AuthService } from '../../../core/services/auth.service';
import { JobService } from '../../../core/services/job.service';
import { NotificationService } from '../../../core/services/notification.service';
import { ProfileService } from '../../../core/services/profile.service';
import { roleLabel } from '../../../core/utils/labels';
import { UserAvatar } from '../user-avatar/user-avatar';

export interface NavItem {
  id: string;
  label: string;
  route: string;
  icon: 'home' | 'network' | 'jobs' | 'messages' | 'notifications' | 'agreements' | 'dashboard';
  roles?: UserRole[];
  badgeCount?: number;
}

export interface BentoItem {
  id: string;
  label: string;
  description: string;
  icon: 'sparkles' | 'voice' | 'briefcase' | 'shield' | 'document' | 'chart';
  tone: 'ai' | 'primary' | 'institutional';
  action?: 'open-chat';
  route?: string;
  queryParams?: Record<string, string>;
}

@Component({
  selector: 'app-navbar',
  standalone: true,
  imports: [CommonModule, FormsModule, RouterLink, RouterLinkActive, UserAvatar],
  templateUrl: './navbar.html',
  host: {
    class: 'block sticky top-0 z-40'
  }
})
export class Navbar {
  private readonly elRef = inject(ElementRef<HTMLElement>);
  private readonly destroyRef = inject(DestroyRef);
  private readonly authService = inject(AuthService);
  private readonly profileService = inject(ProfileService);
  private readonly notificationService = inject(NotificationService);
  private readonly agentService = inject(AgentService);
  private readonly router = inject(Router);
  private readonly jobService = inject(JobService);

  unreadNotifications = input<number | null>(null);
  unreadMessages = input<number>(0);
  userName = input<string>('');
  userSubtitle = input<string>('');
  userAvatarUrl = input<string | null>(null);

  searchChange = output<string>();

  private loadedIdentityUserId: string | null = null;
  private fetchedName = signal<string>('Mi Cuenta');
  private fetchedSubtitle = signal<string>('Ver perfil');
  private fetchedAvatar = signal<string | null>(null);

  searchQuery = '';
  isProfileMenuOpen = signal(false);
  isBentoMenuOpen = signal(false);
  isMobileMenuOpen = signal(false);

  currentRole = this.authService.currentUserRole;
  isLoggedIn = computed(() => Boolean(this.authService.session()?.token));

  // Computados finales que priorizan cache instantánea en frame 0 (cero parpadeo)
  displayName = computed(() => {
    const custom = this.userName()?.trim();
    const cached = this.authService.userDisplayName()?.trim();
    return custom || cached || this.fetchedName();
  });

  displaySubtitle = computed(() => {
    const custom = this.userSubtitle()?.trim();
    const cached = this.authService.userHeadline()?.trim();
    return custom || cached || this.fetchedSubtitle();
  });

  displayAvatar = computed(
    () => this.userAvatarUrl() || this.authService.userAvatarUrl() || this.fetchedAvatar()
  );

  displayUnreadNotifications = computed(() => {
    const manual = this.unreadNotifications();
    return manual !== null ? manual : this.notificationService.unreadCount();
  });

  // Configuración centralizada de opciones para los 3 segmentos
  private readonly allNavItems: NavItem[] = [
    {
      id: 'feed',
      label: 'Inicio',
      route: '/feed',
      icon: 'home'
    },
    {
      id: 'directory',
      label: 'Mi red',
      route: '/directory',
      icon: 'network'
    },
    {
      id: 'jobs-postulant',
      label: 'Buscar trabajo',
      route: '/jobs',
      icon: 'jobs',
      roles: ['POSTULANT']
    },
    {
      id: 'jobs-recruiter',
      label: 'Mis vacantes',
      route: '/recruiter/jobs',
      icon: 'jobs',
      roles: ['RECRUITER']
    },
    {
      id: 'institution-services',
      label: 'Gestión Académica',
      route: '/institution/services',
      icon: 'dashboard',
      roles: ['INSTITUTION']
    },
    {
      id: 'messages',
      label: 'Mensajería',
      route: '/messages',
      icon: 'messages'
    },
    {
      id: 'notifications',
      label: 'Notificaciones',
      route: '/notifications',
      icon: 'notifications'
    }
  ];

  visibleNavItems = computed(() => {
    const role = this.currentRole() || 'POSTULANT';
    return this.allNavItems.filter((item) => !item.roles || item.roles.includes(role));
  });

  bentoItems = computed<BentoItem[]>(() => {
    const role = this.currentRole() || 'POSTULANT';
    const chatShortcut: BentoItem = {
      id: 'ai-assistant',
      label: 'Asistente IA',
      description: 'Chat por texto y voz conectado a tu perfil',
      icon: 'voice',
      tone: 'ai',
      action: 'open-chat'
    };

    if (role === 'RECRUITER') {
      return [
        chatShortcut,
        {
          id: 'design-job',
          label: 'Vacantes y ATS',
          description: 'Diseña ofertas con IA y evalúa talento',
          icon: 'briefcase',
          tone: 'primary',
          route: '/recruiter/jobs'
        },
        {
          id: 'agreements',
          label: 'Convenios',
          description: 'Gestiona prácticas preprofesionales',
          icon: 'document',
          tone: 'institutional',
          route: '/recruiter/jobs',
          queryParams: { tab: 'agreements' }
        },
        {
          id: 'optimize-company-bio',
          label: 'Optimizar Bio IA',
          description: 'Mejora la descripción corporativa',
          icon: 'sparkles',
          tone: 'ai',
          route: '/profile/me'
        }
      ];
    }

    if (role === 'INSTITUTION') {
      return [
        chatShortcut,
        {
          id: 'institution-portal',
          label: 'Acreditaciones',
          description: 'Valida alumnos, skills y convenios',
          icon: 'shield',
          tone: 'institutional',
          route: '/institution/services'
        },
        {
          id: 'employability-ai',
          label: 'Empleabilidad IA',
          description: 'Métricas y diagnóstico por carrera',
          icon: 'chart',
          tone: 'primary',
          route: '/institution/services',
          queryParams: { tab: 'analytics' }
        },
        {
          id: 'optimize-inst-bio',
          label: 'Optimizar Bio IA',
          description: 'Refuerza la reseña institucional',
          icon: 'sparkles',
          tone: 'ai',
          route: '/profile/me'
        }
      ];
    }

    return [
      chatShortcut,
      {
        id: 'ai-jobs',
        label: 'Match de Vacantes',
        description: 'Empleos recomendados según tus skills',
        icon: 'briefcase',
        tone: 'primary',
        route: '/jobs'
      },
      {
        id: 'optimize-bio',
        label: 'Optimizar Bio IA',
        description: 'Potencia tu perfil con IA generativa',
        icon: 'sparkles',
        tone: 'ai',
        route: '/profile/me'
      },
      {
        id: 'network',
        label: 'Mi Red UNEXT',
        description: 'Conecta con reclutadores y pares',
        icon: 'shield',
        tone: 'institutional',
        route: '/directory'
      }
    ];
  });

  roleBadgeLabel = computed(() => roleLabel(this.currentRole() || 'POSTULANT'));

  @HostListener('document:click', ['$event'])
  onDocumentClick(event: Event): void {
    const target = event.target as Node | null;
    if (target && !this.elRef.nativeElement.contains(target)) {
      this.isProfileMenuOpen.set(false);
      this.isBentoMenuOpen.set(false);
    }
  }

  @HostListener('document:keydown.escape')
  onEscape(): void {
    this.isProfileMenuOpen.set(false);
    this.isBentoMenuOpen.set(false);
    this.isMobileMenuOpen.set(false);
  }

  constructor() {
    effect(() => {
      const session = this.authService.session();
      if (!session?.token) {
        this.loadedIdentityUserId = null;
        this.fetchedName.set('Mi Cuenta');
        this.fetchedSubtitle.set('Ver perfil');
        this.fetchedAvatar.set(null);
        this.isProfileMenuOpen.set(false);
        this.isBentoMenuOpen.set(false);
        this.isMobileMenuOpen.set(false);
        this.notificationService.stopPolling();
        return;
      }

      untracked(() => {
        this.notificationService.startPolling();
        if (this.loadedIdentityUserId !== session.userId) {
          this.loadedIdentityUserId = session.userId;
          this.loadIdentityForRole(session.role || 'POSTULANT');
        }
      });
    });

    this.router.events
      .pipe(
        filter((e): e is NavigationEnd => e instanceof NavigationEnd),
        takeUntilDestroyed(this.destroyRef)
      )
      .subscribe(() => {
        this.isProfileMenuOpen.set(false);
        this.isBentoMenuOpen.set(false);
        this.isMobileMenuOpen.set(false);
      });
  }

  private loadIdentityForRole(role: UserRole): void {
    if (role === 'POSTULANT') {
      this.profileService.getMyPostulantProfile().subscribe({
        next: (p) => {
          const full = `${p.firstName || ''} ${p.lastName || ''}`.trim();
          if (full) this.fetchedName.set(full);
          this.fetchedSubtitle.set(
            p.headline || (p.career ? `Estudiante de ${p.career}` : 'Ver perfil')
          );
          if (p.avatarUrl) this.fetchedAvatar.set(p.avatarUrl);
        },
        error: () => {}
      });
    } else if (role === 'RECRUITER') {
      this.profileService.getMyRecruiterProfile().subscribe({
        next: (r) => {
          if (r.companyName) this.fetchedName.set(r.companyName);
          this.fetchedSubtitle.set(r.industry || 'Cuenta Corporativa');
          if (r.companyLogoUrl) this.fetchedAvatar.set(r.companyLogoUrl);
        },
        error: () => {}
      });
    } else if (role === 'INSTITUTION') {
      this.profileService.getMyInstitutionProfile().subscribe({
        next: (i) => {
          if (i.name) this.fetchedName.set(i.name);
          this.fetchedSubtitle.set(i.domain ? `Dominio: ${i.domain}` : 'Institución Oficial');
          if (i.logoUrl) this.fetchedAvatar.set(i.logoUrl);
        },
        error: () => {}
      });
    }
  }

  onSearchSubmit(): void {
    const q = this.searchQuery.trim();
    this.searchChange.emit(q);
    if (!q) {
      if (this.router.url.startsWith('/directory')) {
        this.router.navigate(['/directory']);
      }
      return;
    }

    const role = this.currentRole() || 'POSTULANT';
    this.isMobileMenuOpen.set(false);

    this.jobService.search(q, '', '').subscribe({
      next: (matchingJobs) => {
        if (matchingJobs && matchingJobs.length > 0 && role !== 'INSTITUTION') {
          if (role === 'RECRUITER') {
            this.router.navigate(['/recruiter/jobs'], {
              queryParams: { q, tab: 'market' }
            });
          } else {
            this.router.navigate(['/jobs'], { queryParams: { q } });
          }
        } else {
          this.router.navigate(['/directory'], { queryParams: { search: q } });
        }
      },
      error: () => {
        this.router.navigate(['/directory'], { queryParams: { search: q } });
      }
    });
  }

  toggleProfileMenu(): void {
    this.isMobileMenuOpen.set(false);
    this.isBentoMenuOpen.set(false);
    this.isProfileMenuOpen.update((v) => !v);
  }

  toggleBentoMenu(): void {
    this.isMobileMenuOpen.set(false);
    this.isProfileMenuOpen.set(false);
    this.isBentoMenuOpen.update((v) => !v);
  }

  toggleMobileMenu(): void {
    this.isProfileMenuOpen.set(false);
    this.isBentoMenuOpen.set(false);
    this.isMobileMenuOpen.update((v) => !v);
  }

  handleBentoItem(item: BentoItem): void {
    this.isBentoMenuOpen.set(false);
    this.isMobileMenuOpen.set(false);

    if (item.action === 'open-chat') {
      this.agentService.requestOpenChat();
      return;
    }

    if (item.route) {
      if (item.queryParams) {
        this.router.navigate([item.route], { queryParams: item.queryParams });
      } else {
        this.router.navigate([item.route]);
      }
    }
  }

  logout(): void {
    this.isProfileMenuOpen.set(false);
    this.isBentoMenuOpen.set(false);
    this.isMobileMenuOpen.set(false);
    this.notificationService.stopPolling();
    this.authService.logout();
    this.router.navigate(['/login']);
  }
}
