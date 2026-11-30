import { Component, DestroyRef, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { NavigationEnd, Router, RouterOutlet } from '@angular/router';
import { filter } from 'rxjs';
import { AuthService } from './core/services/auth.service';
import { AiChatWidget } from './shared/components/ai-chat-widget/ai-chat-widget';
import { Navbar } from './shared/components/navbar/navbar';
import { Toast } from './shared/components/toast/toast';

@Component({
  selector: 'app-root',
  standalone: true,
  imports: [RouterOutlet, Navbar, Toast, AiChatWidget],
  templateUrl: './app.html',
  styleUrl: './app.css'
})
export class App {
  private readonly authService = inject(AuthService);
  private readonly router = inject(Router);
  private readonly destroyRef = inject(DestroyRef);

  title = 'unext-web-application';
  readonly currentUrl = signal<string>(this.router.url || '');
  readonly isAuthenticated = computed(() => Boolean(this.authService.session()?.token));

  readonly showNavbar = computed(() => {
    const url = this.currentUrl();
    return this.isAuthenticated() && !url.startsWith('/login') && !url.startsWith('/register');
  });

  constructor() {
    this.router.events
      .pipe(
        filter((e): e is NavigationEnd => e instanceof NavigationEnd),
        takeUntilDestroyed(this.destroyRef)
      )
      .subscribe((event) => {
        this.currentUrl.set(event.urlAfterRedirects || event.url);
      });
  }
}
