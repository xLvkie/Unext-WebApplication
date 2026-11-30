import { Injectable, effect, inject, signal } from '@angular/core';
import { DOCUMENT } from '@angular/common';

export type AppLocale = 'es-419' | 'en-US';

const COPY: Record<AppLocale, Record<string, string>> = {
  'es-419': {
    'nav.feed': 'Inicio',
    'nav.directory': 'Mi red',
    'nav.jobs-postulant': 'Buscar trabajo',
    'nav.jobs-recruiter': 'Mis vacantes',
    'nav.institution-services': 'Servicios institucionales',
    'nav.messages': 'Mensajería',
    'nav.notifications': 'Notificaciones',
    'nav.search': 'Buscar vacantes, empresas o talento',
    'nav.language': 'Cambiar a inglés',
    'login.hero': 'Conecta tu talento con las mejores oportunidades',
    'login.submit': 'Ingresar',
    'login.required': 'Por favor, completa tu correo y contraseña.',
    'ai.generate': 'Generar',
    'ai.close': 'Cerrar',
    'ai.loading': 'Consultando al agente…',
    'ai.empty': 'Escribe el puesto que quieres publicar.',
    'ai.failed': 'El agente no pudo responder. Revisa que el backend esté encendido y que GEMINI_API_KEY esté configurada.',
    'ai.analysis': 'Diagnóstico del agente',
  },
  'en-US': {
    'nav.feed': 'Home',
    'nav.directory': 'My network',
    'nav.jobs-postulant': 'Find jobs',
    'nav.jobs-recruiter': 'My jobs',
    'nav.institution-services': 'Institution services',
    'nav.messages': 'Messages',
    'nav.notifications': 'Notifications',
    'nav.search': 'Search jobs, companies or talent',
    'nav.language': 'Switch to Spanish',
    'login.hero': 'Connect your talent with real opportunities',
    'login.submit': 'Sign in',
    'login.required': 'Please enter your email and password.',
    'ai.generate': 'Generate',
    'ai.close': 'Close',
    'ai.loading': 'Asking the agent…',
    'ai.empty': 'Type the role you want to publish.',
    'ai.failed': 'The agent could not answer. Check that the backend is running and GEMINI_API_KEY is set.',
    'ai.analysis': 'Agent diagnosis',
  },
};

@Injectable({ providedIn: 'root' })
export class LocaleService {
  private readonly document = inject(DOCUMENT);
  readonly locale = signal<AppLocale>(this.read());

  constructor() {
    effect(() => {
      const locale = this.locale();
      localStorage.setItem('unext_locale', locale);
      this.document.documentElement.lang = locale === 'en-US' ? 'en' : 'es';
    });
  }

  t(key: string): string {
    return COPY[this.locale()][key] ?? COPY['es-419'][key] ?? key;
  }

  toggle(): void {
    this.locale.update((current) => (current === 'es-419' ? 'en-US' : 'es-419'));
  }

  private read(): AppLocale {
    return localStorage.getItem('unext_locale') === 'en-US' ? 'en-US' : 'es-419';
  }
}
