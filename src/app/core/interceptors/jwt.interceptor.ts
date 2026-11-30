import { HttpErrorResponse, HttpInterceptorFn } from '@angular/common/http';
import { inject } from '@angular/core';
import { Router } from '@angular/router';
import { catchError, throwError } from 'rxjs';
import { environment } from '../../../environments/environment';
import { AuthService } from '../services/auth.service';
import { ToastService } from '../services/toast.service';

function isApiRequestUrl(url: string): boolean {
  const apiBase = environment.apiUrl.replace(/\/+$/, '');
  const trimmedUrl = url.trim();

  if (apiBase.startsWith('http://') || apiBase.startsWith('https://')) {
    return (
      trimmedUrl === apiBase ||
      trimmedUrl.startsWith(`${apiBase}/`) ||
      trimmedUrl.startsWith(`${apiBase}?`) ||
      trimmedUrl === '/api' ||
      trimmedUrl.startsWith('/api/') ||
      trimmedUrl.startsWith('/api?')
    );
  }

  const matchesRelative =
    trimmedUrl === apiBase ||
    trimmedUrl.startsWith(`${apiBase}/`) ||
    trimmedUrl.startsWith(`${apiBase}?`);

  if (matchesRelative) {
    return true;
  }

  if (typeof window !== 'undefined') {
    const sameOriginBase = `${window.location.origin}${apiBase}`;
    return (
      trimmedUrl === sameOriginBase ||
      trimmedUrl.startsWith(`${sameOriginBase}/`) ||
      trimmedUrl.startsWith(`${sameOriginBase}?`)
    );
  }

  return false;
}

function isAuthEndpoint(url: string): boolean {
  const apiBase = environment.apiUrl.replace(/\/+$/, '');
  const trimmedUrl = url.trim();

  return (
    trimmedUrl.startsWith(`${apiBase}/auth/`) ||
    trimmedUrl.startsWith('/api/auth/') ||
    (typeof window !== 'undefined' &&
      trimmedUrl.startsWith(`${window.location.origin}${apiBase}/auth/`))
  );
}

// Adjunta el token JWT únicamente a rutas protegidas de nuestra API y limpia sesión ante 401
export const jwtInterceptor: HttpInterceptorFn = (req, next) => {
  const authService = inject(AuthService);
  const router = inject(Router);
  const toastService = inject(ToastService);

  const isApi = isApiRequestUrl(req.url);
  const isAuth = isAuthEndpoint(req.url);
  const token = isApi && !isAuth ? authService.getToken() : null;

  const outgoingReq = token
    ? req.clone({
        setHeaders: {
          Authorization: `Bearer ${token.trim()}`
        }
      })
    : req;

  return next(outgoingReq).pipe(
    catchError((error: unknown) => {
      if (error instanceof HttpErrorResponse && error.status === 401 && isApi && !isAuth) {
        const hadSession = Boolean(authService.session()?.token);
        authService.logout();

        const currentUrl = router.url || '';
        if (!currentUrl.startsWith('/login') && !currentUrl.startsWith('/register')) {
          if (hadSession) {
            toastService.show('Tu sesión expiró. Inicia sesión nuevamente.', 'warning', 4500);
          }
          void router.navigate(['/login'], { replaceUrl: true });
        }
      }

      return throwError(() => error);
    })
  );
};
