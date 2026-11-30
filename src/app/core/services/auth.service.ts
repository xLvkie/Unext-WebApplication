import { Injectable, inject, signal } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Observable, tap } from 'rxjs';
import { LoginRequest, RegisterRequest, Session, UserRole } from '../models/auth.model';
import { environment } from '../../../environments/environment';

@Injectable({
  providedIn: 'root'
})
export class AuthService {
  private http = inject(HttpClient);
  private readonly API_URL = `${environment.apiUrl}/auth`;

  private readonly AVATAR_STORAGE_KEY = 'unext_avatar_url';
  private readonly NAME_STORAGE_KEY = 'unext_display_name';
  private readonly HEADLINE_STORAGE_KEY = 'unext_user_headline';

  // Signal que contiene el token, userId, role y si el perfil está completo
  session = signal<Session | null>(this.loadStoredSession());

  // Signal que usa el Navbar y pantallas de Auth
  currentUserRole = signal<UserRole | null>(this.session()?.role ?? null);

  // Caché reactiva de identidad para renderizado instantáneo sin parpadeo de iniciales
  userAvatarUrl = signal<string | null>(
    this.session() ? this.readStorage(this.AVATAR_STORAGE_KEY) : null
  );
  userDisplayName = signal<string>(
    this.session() ? this.readStorage(this.NAME_STORAGE_KEY) || '' : ''
  );
  userHeadline = signal<string>(
    this.session() ? this.readStorage(this.HEADLINE_STORAGE_KEY) || '' : ''
  );

  login(credentials: LoginRequest): Observable<Session> {
    return this.http.post<Session>(`${this.API_URL}/login`, credentials).pipe(
      tap((res: Session) => {
        this.saveSession(res);
      })
    );
  }

  register(data: RegisterRequest): Observable<Session> {
    return this.http.post<Session>(`${this.API_URL}/register`, data).pipe(
      tap((res: Session) => {
        if (res && res.token) {
          this.saveSession(res, data.role);
        }
      })
    );
  }

  private saveSession(res: Partial<Session>, fallbackRole?: UserRole): void {
    if (!res.token || this.isTokenExpired(res.token)) return;
    localStorage.setItem('unext_token', res.token);

    const decoded = this.decodeJwtPayload(res.token);
    const role: UserRole =
      res.role || decoded?.role || decoded?.authorities?.[0] || fallbackRole || 'POSTULANT';
    const userId: string = res.userId || decoded?.userId || decoded?.sub || '';
    const isProfileCompleted = Boolean(res.isProfileCompleted ?? decoded?.isProfileCompleted ?? false);

    const previousUserId = localStorage.getItem('unext_user_id');
    if (previousUserId && previousUserId !== userId) {
      this.clearCachedIdentity();
    }

    localStorage.setItem('unext_role', role);
    localStorage.setItem('unext_user_id', userId);
    localStorage.setItem('unext_profile_completed', String(isProfileCompleted));

    this.currentUserRole.set(role);
    this.session.set({
      token: res.token,
      userId,
      role,
      isProfileCompleted
    });
  }

  updateCachedIdentity(identity: {
    displayName?: string | null;
    avatarUrl?: string | null;
    headline?: string | null;
  }): void {
    if (identity.displayName !== undefined) {
      const cleanName = (identity.displayName || '').trim();
      this.userDisplayName.set(cleanName);
      this.writeStorage(this.NAME_STORAGE_KEY, cleanName || null);
    }

    if (identity.avatarUrl !== undefined) {
      const cleanAvatar = (identity.avatarUrl || '').trim();
      const nextAvatar = cleanAvatar ? cleanAvatar : null;
      this.userAvatarUrl.set(nextAvatar);
      this.writeStorage(this.AVATAR_STORAGE_KEY, nextAvatar);
    }

    if (identity.headline !== undefined) {
      const cleanHeadline = (identity.headline || '').trim();
      this.userHeadline.set(cleanHeadline);
      this.writeStorage(this.HEADLINE_STORAGE_KEY, cleanHeadline || null);
    }
  }

  private clearCachedIdentity(): void {
    this.userAvatarUrl.set(null);
    this.userDisplayName.set('');
    this.userHeadline.set('');
    this.writeStorage(this.AVATAR_STORAGE_KEY, null);
    this.writeStorage(this.NAME_STORAGE_KEY, null);
    this.writeStorage(this.HEADLINE_STORAGE_KEY, null);
  }

  private readStorage(key: string): string | null {
    try {
      return localStorage.getItem(key);
    } catch {
      return null;
    }
  }

  private writeStorage(key: string, value: string | null): void {
    try {
      if (value === null || value === '') {
        localStorage.removeItem(key);
      } else {
        localStorage.setItem(key, value);
      }
    } catch {
      // Ignora cuota excedida al guardar DataURLs grandes; el signal en memoria permanece actualizado
    }
  }

  private clearStoredSessionStorage(): void {
    try {
      localStorage.removeItem('unext_token');
      localStorage.removeItem('unext_role');
      localStorage.removeItem('unext_user_id');
      localStorage.removeItem('unext_profile_completed');
      localStorage.removeItem(this.AVATAR_STORAGE_KEY);
      localStorage.removeItem(this.NAME_STORAGE_KEY);
      localStorage.removeItem(this.HEADLINE_STORAGE_KEY);
    } catch {
      // Ignora fallos de almacenamiento restringido
    }
  }

  private loadStoredSession(): Session | null {
    const token = this.readStorage('unext_token');
    if (!token) return null;

    if (this.isTokenExpired(token)) {
      this.clearStoredSessionStorage();
      return null;
    }

    const decoded = this.decodeJwtPayload(token);
    const role = (this.readStorage('unext_role') as UserRole) || decoded?.role || 'POSTULANT';
    const userId = this.readStorage('unext_user_id') || decoded?.userId || decoded?.sub || '';
    const isProfileCompleted = this.readStorage('unext_profile_completed') === 'true';

    return {
      token,
      userId,
      role,
      isProfileCompleted
    };
  }

  private decodeJwtPayload(token: string): any {
    try {
      const parts = token.split('.');
      if (parts.length !== 3 || !parts[1]) {
        return null;
      }
      const base64Url = parts[1].replace(/-/g, '+').replace(/_/g, '/');
      const padded = base64Url.padEnd(base64Url.length + ((4 - (base64Url.length % 4)) % 4), '=');
      return JSON.parse(window.atob(padded));
    } catch {
      return null;
    }
  }

  isTokenExpired(token: string): boolean {
    const payload = this.decodeJwtPayload(token);
    if (!payload) {
      return true;
    }
    if (typeof payload.exp === 'number') {
      return payload.exp * 1000 <= Date.now();
    }
    return false;
  }

  getToken(): string | null {
    const token = this.readStorage('unext_token');
    if (!token) {
      return null;
    }
    if (this.isTokenExpired(token)) {
      this.logout();
      return null;
    }
    return token;
  }

  getStoredRole(): UserRole | null {
    if (!this.getToken()) {
      return null;
    }
    return (this.readStorage('unext_role') as UserRole) || this.session()?.role || null;
  }

  markProfileAsCompleted(): void {
    localStorage.setItem('unext_profile_completed', 'true');
    const current = this.session();
    if (current) {
      this.session.set({ ...current, isProfileCompleted: true });
    }
  }

  logout(): void {
    this.clearStoredSessionStorage();
    this.userAvatarUrl.set(null);
    this.userDisplayName.set('');
    this.userHeadline.set('');
    this.currentUserRole.set(null);
    this.session.set(null);
  }
}