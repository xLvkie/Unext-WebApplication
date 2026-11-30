# AGENTS.md — Arquitectura, Convenciones y Estado del Repositorio (`Unext-WebApplication`)

Este documento describe con exactitud el estado actual, la arquitectura, las convenciones de desarrollo, el sistema de diseño y los puntos de extensión del frontend de **UNEXT** (ecosistema interuniversitario y laboral para Postulantes, Empresas Reclutadoras e Instituciones Educativas), basado 100% en la inspección directa del código fuente del repositorio.

---

## 1. Stack Técnico y Versiones Reales

### Dependencias y Herramientas (`package.json` & `angular.json`)
- **Gestor de paquetes:** `pnpm@12.14.0` (configurado en `package.json` y `angular.json` bajo `cli.packageManager: "pnpm"`).
- **Framework Principal:** Angular `^22.2.0` (`@angular/core`, `@angular/common`, `@angular/forms`, `@angular/platform-browser`, `@angular/router`, `@angular/compiler`).
- **Angular CLI / Build System:** `@angular/cli` `^22.2.3` y `@angular/build` `^22.2.3` (utiliza el builder moderno `@angular/build:application` con punto de entrada en `src/main.ts`).
- **Lenguaje y Runtime Reactivo:**
  - `typescript`: `~6.0.2`
  - `rxjs`: `~7.8.0`
  - `zone.js`: `^0.16.3` (configurado con `provideZoneChangeDetection({ eventCoalescing: true })` en `app.config.ts`)
  - `tslib`: `^2.3.0`
- **Estilos y Post-procesamiento:**
  - `tailwindcss`: `^3.4.19`
  - `postcss`: `^8.5.30`
  - `autoprefixer`: `^10.6.1`
  - `prettier`: `^3.8.1`
- **Testing:**
  - `vitest`: `^5.0.0` y `jsdom`: `^30.0.0` (ejecutados vía `@angular/build:unit-test`).
- **Librerías de Iconos / UI Externas:** **Ninguna instalada.** Todos los iconos del proyecto son **exclusivamente SVGs inline** (`<svg viewBox="0 0 24 24" ...>` con trazo `stroke-width="1.75"`, `stroke-linecap="round"`, `stroke-linejoin="round"`), sin emojis ni caracteres decorativos en botones, pestañas, badges o cabeceras. No se deben importar paquetes externos como Lucide, FontAwesome o Angular Material sin autorización previa.

### Configuración de Entornos, Proxy y Despliegue (Netlify)
- **`src/environments/environment.ts`:**
  ```ts
  export const environment = {
    apiUrl: '/api',
  };
  ```
  Se mantiene intacto en el repositorio con `'/api'` para preservar el flujo local.
- **`proxy.conf.json`:**
  El comando `pnpm start` ejecuta `ng serve --proxy-config proxy.conf.json`, redirigiendo todas las peticiones de `/api` hacia el backend local en `http://127.0.0.1:8080` (`secure: false`, `changeOrigin: true`).
- **`netlify.toml` (despliegue estático conectado a Render):**
  - `publish`: `"dist/unext-web-application/browser"` (carpeta de salida de `@angular/build:application` para el proyecto `unext-web-application` definido en `angular.json`).
  - `NODE_VERSION`: `"22"` y variable `API_URL` inicial `"https://unext-web-services.onrender.com/api"` (sobrescribible en variables de entorno de Netlify).
  - En build time, `command` ejecuta `corepack enable && pnpm install --frozen-lockfile && sed -i.bak "s|'/api'|'$API_URL'|" src/environments/environment.ts && pnpm build`, inyectando `API_URL` sin alterar el repositorio local.
  - Regla SPA (`[[redirects]]`): redirige `/*` hacia `/index.html` con estado `200` para soportar recargas directas en cualquier ruta de Angular Router.

---

## 2. Estructura y Factorización de Carpetas (`src/app/`)

El proyecto sigue una arquitectura modular por capas (`core`, `shared`, `pages`) con una convención de nombres **sin sufijos redundantes** en los archivos de componentes (ej. `dashboard.ts` y `dashboard.html` en lugar de `dashboard.component.ts`).

```text
src/
├── environments/
│   └── environment.ts                         # Configuración de apiUrl ('/api')
├── index.html                                 # Documento HTML raíz (`lang="es"`, título base `UNEXT | Talento universitario` y `<link rel="icon" type="image/svg+xml" href="favicon.svg">`)
├── styles.css                                 # Directivas Tailwind, fuente Montserrat y clases @layer components
├── main.ts                                    # Bootstrap de la aplicación con appConfig
└── app/
    ├── app.config.ts                          # Providers globales: Router + withViewTransitions(), UnextTitleStrategy, ZoneChangeDetection, HttpClient + jwtInterceptor
    ├── app.routes.ts                          # Mapa completo de rutas con carga diferida (loadComponent), títulos en español, guards y redirecciones por rol
    ├── app.ts / app.html / app.css            # Shell raíz persistente (<app-navbar /> según sesión/ruta, <router-outlet />, <app-toast /> y <app-ai-chat-widget />)
    ├── core/                                  # Lógica transversal, seguridad, contratos de datos y servicios singleton
    │   ├── guards/
    │   │   ├── auth.guard.ts                  # authGuard (requiere token vigente) y guestGuard (redirige a /feed si ya hay sesión)
    │   │   └── role.guard.ts                  # roleGuard(...allowedRoles: UserRole[]) con fallback a /feed
    │   ├── interceptors/
    │   │   └── jwt.interceptor.ts             # Inyecta Bearer JWT únicamente hacia environment.apiUrl (excepto /auth/) y redirige a /login ante 401
    │   ├── models/                            # Interfaces y tipos TypeScript estrictos
    │   │   ├── agent.model.ts                 # Contratos IA: AgentChat*, VoiceChatResponse, BioOptimize*, TalentAnalysis*, JobDesign*, EmployabilityInsights*, AgentUiMessage
    │   │   ├── auth.model.ts                  # UserRole ('POSTULANT' | 'RECRUITER' | 'INSTITUTION'), Session, Login/RegisterRequest
    │   │   ├── chat.model.ts                  # ChatMessage, Contact, Conversation
    │   │   ├── feed.model.ts                  # FeedPostResponse, FeedPostRequest, FeedPostUpdateRequest, FeedPostImportantRequest, FeedCommentResponse y maxImportantPostsForRole()
    │   │   ├── job.model.ts                   # JobOffer, JobApplication, JobRecommendationResponse, RecruiterApplicationItem, AgreementResponse...
    │   │   ├── notification.model.ts          # NotificationCategory, NotificationItem
    │   │   ├── profile.model.ts               # Modelos de perfil y skills para Postulant, Recruiter e Institution
    │   │   └── validation.model.ts            # AcademicVerificationRequest, SkillValidationRequest/Response
    │   ├── services/                          # Servicios HTTP y de UI (@Injectable({ providedIn: 'root' }))
    │   │   ├── agent.service.ts               # Cliente REST /api/agent/* + signal openChatRequested() para abrir el widget desde Bento Menu
    │   │   ├── auth.service.ts                # Login, registro, decodificación JWT y validación de claim exp, Signals de sesión/rol y caché localStorage de identidad visual
    │   │   ├── chat.service.ts                # Bandeja (/messages/inbox), historial (/messages/history/:id) y envío (/messages/send)
    │   │   ├── connection.service.ts          # Grafo social (/connections/overview, status, request, accept, remove, follow)
    │   │   ├── directory.service.ts           # Directorio unificado (forkJoin de los 3 roles), estado isLoading/hasLoaded, caché de nombres/avatares y peers diarios
    │   │   ├── feed.service.ts                # CRUD completo de posts (/feed: crear, PUT editar, likes, comentarios, PATCH /important) con normalización isImportant/important
    │   │   ├── job.service.ts                 # Buscador público (/jobs), recomendaciones, postulaciones y panel privado (/recruiter/jobs, agreements)
    │   │   ├── notification.service.ts        # Notificaciones (/notifications) con polling automático cada 10s, limpieza al expirar/cerrar sesión y unreadCount computed
    │   │   ├── profile.service.ts             # CRUD de perfiles (/profiles/{role}/me), sincronización de caché de identidad vía tap(), skills, vistas públicas y verificación OTP
    │   │   ├── toast.service.ts               # Cola ordenada global de notificaciones toast (signal<ToastItem[]>, máx. 5) con salida animada (200 ms)
    │   │   └── validation.service.ts          # Solicitudes de verificación académica y validación de skills (/validations)
    │   ├── strategies/
    │   │   └── unext-title.strategy.ts        # UnextTitleStrategy + formatUnextTitle(): títulos `<Sección> | UNEXT` y fallback `UNEXT | Talento universitario`
    │   └── utils/                             # Funciones puras utilitarias y de seguridad
    │       ├── api-error.ts                   # readApiError(): normaliza errores HTTP (0, 401, 403, strings o JSON detail/message)
    │       ├── file-media.ts                  # Validación por magic bytes (detectFileSignature/assertFileMagicBytes), resizeImageFile() a .webp (fallback JPEG), readFileAsDataUrl(), processFeedMediaFileDetailed() y estimateDataUrlBytes()
    │       ├── format.ts                      # toDate() (soporta ISO string y arrays de Spring Boot), formatMoney() (PEN), formatPosted(), initials()
    │       ├── labels.ts                      # Diccionarios de traducción a español (modalityLabel, experienceLabel, applicationLabel, roleLabel...)
    │       └── safe-url.ts                    # safePdfResourceUrl() estricto (data:application/pdf;base64,), safeExternalHttpUrl() y isSafeDownloadUrl() anti-XSS
    ├── shared/                                # Componentes y pipes UI reutilizables entre páginas
    │   ├── pipes/
    │   │   └── ai-markdown.pipe.ts            # AiMarkdownPipe (aiMarkdown): escapa HTML peligroso (&, <, >, ", ') antes de convertir Markdown controlado a SafeHtml
    │   └── components/
    │       ├── ai-chat-widget/                # AiChatWidget: asistente flotante estático (app-ai-fab / app-ai-panel) por rol con texto, voz multiplataforma (/agent/voice), TTS y apertura remota
    │       ├── alert-modal/                   # Modal de confirmación/alerta con variantes ('warning' | 'info' | 'danger') y animación de entrada
    │       ├── bio-optimizer-button/          # BioOptimizerButton (.btn-match): optimizador IA de biografía/descripción con vista previa
    │       ├── breadcrumbs/                   # Breadcrumbs: ruta jerárquica navegable con icono Home SVG para vistas internas
    │       ├── create-post-modal/             # CreatePostModal: modal reutilizable de creación/edición de posts con adjuntos optimizados (.webp/GIF/video) y toggle Importante
    │       ├── kebab-menu/                    # KebabMenu: menú contextual SVG vertical de 3 puntos (Editar, Destacar/Fijar, Eliminar) con cierre al click exterior / Escape
    │       ├── navbar/                        # Barra superior sticky persistente (app-navbar en app.html), adaptativa por rol, Menú Hamburguesa (< lg), Bento Menu IA 3×3 y buscador inteligente
    │       ├── profile-cv-card/               # Tarjeta de subida, vista previa PDF validada con safePdfResourceUrl() y descarga segura de CV
    │       ├── profile-sidebar/               # Barra lateral de perfiles (Publicaciones importantes fijadas + Personas sugeridas con UserAvatar)
    │       ├── profile-skills-card/           # Tarjeta de habilidades técnicas, selector de Top Skills (estrella SVG máx 3) y sello institucional
    │       ├── toast/                         # Pila global estática de notificaciones toast (app-toast-stack, top-20 right-4 z-50) con animaciones CSS de entrada/salida y barra de progreso
    │       └── user-avatar/                   # UserAvatar: avatar sin parpadeo (Skeleton mientras carga, imagen real, iniciales solo ante ausencia confirmada)
    └── pages/                                 # Vistas principales enrutadas
        ├── auth/
        │   ├── login/                         # login.ts / login.html
        │   └── register/                      # register.ts / register.html (selector de 3 segmentos con reglas de negocio dinámicas)
        ├── dashboard/                         # dashboard.ts / dashboard.html / dashboard.css (Feed central + widgets laterales adaptativos por rol)
        ├── institution/                       # institution-portal.ts / institution-portal.html (Centro de Gestión Académica y Empleabilidad)
        ├── jobs/
        │   ├── job-search.ts / .html          # Buscador y recomendador de empleos para POSTULANT (vista split master-detail en desktop)
        │   └── recruiter/
        │       └── recruiter-jobs.ts / .html  # Centro de vacantes, embudo ATS de candidatos, convenios y explorador de mercado para RECRUITER
        ├── messages/                          # messages.ts / messages.html (Chat en tiempo real con polling de 8s entre conexiones confirmadas)
        ├── network/                           # network.ts / network.html (Mi Red: gestión de invitaciones, conexiones, seguimiento y directorio)
        ├── notifications/                     # notifications.ts / notifications.html (Centro de notificaciones filtrable con redirección inteligente)
        └── profile/
            ├── postulant/                     # postulant-profile.ts/.html (propio) y public-pos-profile.ts/.html (público)
            ├── recruiter/                     # recruiter-profile.ts/.html (propio + modal OTP) y public-rec-profile.ts/.html (público)
            └── institution/                   # institution-profile.ts/.html (propio + modal OTP) y public-inst-profile.ts/.html (público)
```

---

## 3. Patrones de Desarrollo y Estado en Uso

### Estructura de Componentes y Control Flow
- **100% Standalone Components:** Todos los componentes declaran `standalone: true` e importan directamente sus dependencias (`CommonModule`, `FormsModule`, `RouterLink`, etc.). No existen `NgModules`.
- **Inyección de Dependencias:** Se utiliza exclusivamente la función `inject()` de `@angular/core` como propiedades de clase (`private authService = inject(AuthService);`), nunca inyección por constructor.
- **Inputs y Outputs basados en Signals:** Los componentes compartidos (`Navbar`, `UserAvatar`, `Breadcrumbs`, `KebabMenu`, `AlertModal`, `ProfileCvCard`, `ProfileSidebar`, `ProfileSkillsCard`, `BioOptimizerButton`, `CreatePostModal`) utilizan las funciones modernas `input<T>()` y `output<T>()` de `@angular/core` en lugar de los decoradores tradicionales `@Input()` y `@Output()`. También se usa `viewChild<ElementRef>(...)` en `Messages` y `AiChatWidget`.
- **Ciclo de Vida y Limpieza (`DestroyRef`):** En componentes con recursos de navegador o temporizadores (como `AiChatWidget`), se utiliza `DestroyRef.onDestroy(...)` junto con `Subscription` / `takeUntilDestroyed()` para liberar `MediaRecorder`, pistas de `MediaStream`, `window.speechSynthesis` y temporizadores.
- **Control Flow Moderno en Plantillas:** Las vistas HTML utilizan exclusivamente la sintaxis nativa `@if / @else`, `@for (...; track ...)` (con bloques `@empty`) y `@switch / @case`.

### Gestión de Estado Reactivo, Navegación y Hidratación Sin Parpadeo
- **Signals (`signal`, `computed`, `effect`):**
  - Todo el estado local de las vistas (listas de datos, banderas de carga `isLoading`, pestañas activas `activeTab`, modales abiertos y filtros) se modela con `signal<T>()`.
  - **Cola Global de Toasts (`ToastService` + `<app-toast />`):** Montada una sola vez en `app.html` (`unext-static-toast fixed top-20 right-4 sm:right-6 z-50`), gestiona hasta 5 alertas apiladas con animación CSS de entrada (`slideInRight`), barra de progreso y animación de salida (`fadeOutRight`, `200 ms`) antes de eliminarse del `signal<ToastItem[]>([])`.
  - **Transiciones Nativas Aisladas y `Navbar` Persistente (`withViewTransitions()`):** Configurado en `provideRouter(routes, withViewTransitions())` dentro de `app.config.ts`. `<app-navbar />` y `<app-ai-chat-widget />` se montan de forma persistente dentro de `app.html` mediante `@if (showNavbar())` y `@defer (on immediate)` (con un `@placeholder` `h-16` para `Navbar`), manteniendo el bundle inicial estrictamente por debajo de `500 kB`, ocultándolos en `/login` y `/register` y reaccionando vía `effect()` a `authService.session()` y `Router.events`. En `src/styles.css`, `::view-transition-old/new(root)` y los grupos estáticos (`app-navbar`, `app-ai-fab`, `app-ai-panel`, `app-toast-stack`) mantienen `animation: none` y orden `z-index` superior, mientras únicamente `main` (`view-transition-name: page-content`) ejecuta la transición suave (`130ms` salida / `180ms` entrada). Además, `html { scrollbar-gutter: stable; }` y los enlaces de ancho constante (`font-medium` invariable + `shrink-0` en `<nav>`) evitan cualquier salto horizontal entre páginas largas y vistas de altura fija (`JobSearch`, `Messages`).
  - **Hidratación de Avatar e Identidad Sin Parpadeo:** `AuthService` persiste exclusivamente en `localStorage` (sin cookies para compatibilidad cross-domain Netlify/Render, envuelto en `try/catch`) las claves `unext_avatar_url`, `unext_display_name` y `unext_user_headline`, actualizadas automáticamente vía `tap()` en `ProfileService`. `UserAvatar` y los Skeleton Loaders geométricos muestran pulso suave mientras `isLoading()` / `directoryService.isLoading()` está activo, evitando destellos de iniciales falsas antes de responder la API.
  - Los derivados de UI (contadores, listas filtradas, iniciales, validaciones de permisos, textos seguros de banners) se calculan de forma declarativa mediante `computed(() => ...)`.
  - Se utiliza `effect()` junto con `untracked()` en páginas como `JobSearch` y `Messages` para reaccionar automáticamente a cambios en `this.auth.session()`.
- **RxJS (`Observable`, `forkJoin`, `interval`, `takeUntilDestroyed`):**
  - Las llamadas HTTP retornan `Observable<T>`.
  - Se emplea `forkJoin` con `catchError(() => of(...))` para cargas paralelas resilientes (ej. `DirectoryService.load()` e `InstitutionPortal`).
  - **Polling en tiempo real:** `NotificationService` sincroniza notificaciones cada **10 segundos** (`interval(10000)`), y `Messages` actualiza la bandeja e historial activo cada **8 segundos** (`interval(8000).pipe(takeUntilDestroyed())`).

### Manejo de Formularios y Archivos Multimedia
- **Enfoque de Formularios:** No se usa `ReactiveFormsModule` (`FormGroup`/`FormControl`). Se utilizan dos patrones limpios:
  1. **`FormsModule` + `[(ngModel)]`** sobre objetos planos tipados en el componente (ej. `form: PostulantProfileRequest`, `jobForm: JobOfferRequest`, `agreementForm: AgreementCreateRequest`) o propiedades primitivas (`email`, `password`, `newPostContent`), validando manualmente en el método `onSubmit()` / `save*()`.
  2. **Bindings directos con Signals** en buscadores y filtros reactivos (`[value]="keyword()"` + `(input)="onKeyword($event)"`), como en `JobSearch` y `Messages`.
- **Procesamiento Client-Side de Archivos (`file-media.ts`):**
  - Los avatares/logos se redimensionan en el navegador con HTML5 Canvas a **400×400 px** (`resizeImageFile(file, 400, 400, 0.80)`) y las portadas/banners a **1584×396 px**, codificados automáticamente en **`.webp`** (`canvas.toDataURL('image/webp', 0.80)`) con fallback seguro a `image/jpeg` si el navegador no soporta codificación WebP.
  - Para publicaciones (`processFeedMediaFileDetailed()` / `processFeedMediaFile()`):
    - **Imágenes estáticas (`.jpg`, `.jpeg`, `.png`, `.webp`):** se aceptan hasta **15 MB**, se redimensionan proporcionalmente a máx. **1280 px** de lado y se convierten a **`.webp`** (`0.80`, con reintento a `0.68` si supera `5 MB`).
    - **GIFs animados (`.gif`):** detectados por `image/gif` o extensión `.gif` para **evitar Canvas** y conservar la animación, validando un límite máximo de **4 MB**.
    - **Videos (`.mp4`, `.webm`):** validan duración máxima de **60 s**; los archivos `> 4 MB` (hasta `25 MB` de entrada) intentan compresión ligera en cliente a `video/webm` (`720 px` de ancho máx., `24 fps`, `900 kbps`) mediante `<video>` + `<canvas>` + `MediaRecorder` con reporte de progreso (`MediaProcessingProgress`), exigiendo un máximo final de **8 MB**.
  - **Validación Binaria por Magic Bytes (`detectFileSignature` / `assertFileMagicBytes`):** Antes de leer o convertir cualquier archivo subido en `resizeImageFile()`, `readFileAsDataUrl(..., allowedSignatures)` y `processFeedMediaFileDetailed()`, se inspeccionan los primeros 32 bytes mediante `file.slice(0, 32).arrayBuffer()` para confirmar su firma real (`%PDF`, `PNG`, `JPEG`, `GIF87a/89a`, `RIFF....WEBP`, `ftyp` MP4, `EBML` WebM, `OLE2` DOC y `PK` DOCX), bloqueando archivos renombrados o scripts encubiertos.
  - Los documentos (CV en PDF/DOC/DOCX hasta 5 MB, evidencias académicas/skills en PDF o imagen hasta 5 MB y convenios hasta 6 MB) se validan y convierten a DataURL con `readFileAsDataUrl()`.

### Comunicación HTTP, Seguridad Frontend y Sesión de los 3 Roles
- **`HttpClient` e Interceptor (`jwtInterceptor`):**
  - Configurado en `app.config.ts` mediante `provideHttpClient(withInterceptors([jwtInterceptor]))`.
  - `jwtInterceptor` adjunta `Authorization: Bearer <token>` **exclusivamente** a peticiones dirigidas a `environment.apiUrl` (o rutas relativas `/api/` de mismo origen, excluyendo `/auth/`), evitando cualquier fuga del JWT hacia dominios externos.
  - Ante respuestas `401 Unauthorized` desde rutas protegidas de la API, ejecuta `authService.logout()`, notifica la expiración con `ToastService` (si había sesión activa) y redirige a `/login` con `replaceUrl: true`.
- **Gestión de Sesión y Expiración JWT (`AuthService`):**
  - Maneja 3 roles definidos por `UserRole = 'POSTULANT' | 'RECRUITER' | 'INSTITUTION'`.
  - Al leer o decodificar el JWT desde `localStorage` (`loadStoredSession()`, `getToken()`, `getStoredRole()`), `AuthService.isTokenExpired()` inspecciona el claim `exp` (`payload.exp * 1000 <= Date.now()`) y limpia automáticamente la sesión si el token venció; `NotificationService` detiene el polling reactivamente mediante `effect()`.
  - Persiste exclusivamente en `localStorage` (sin cookies para despliegue cross-domain) las claves `unext_token`, `unext_role`, `unext_user_id`, `unext_profile_completed` junto con la caché visual `unext_avatar_url`, `unext_display_name` y `unext_user_headline`.
- **Prevención XSS, Sanitización de PDFs y Enlaces Externos (`safe-url.ts`):**
  - `safePdfResourceUrl()` valida estrictamente que el documento comience por `data:application/pdf;base64,` con carga base64 válida antes de llamar a `DomSanitizer.bypassSecurityTrustResourceUrl(...)` (usada en `ProfileCvCard` y `PublicPosProfile`, cero llamadas directas fuera de `safe-url.ts`).
  - `safeExternalHttpUrl()` e `isSafeDownloadUrl()` validan sitios web externos, evidencias y descargas (`http(s)://` o DataURLs seguros de PDF/DOC/DOCX/imagen) en `InstitutionPortal`, `RecruiterJobs`, `PostulantProfile`, `PublicPosProfile`, `RecruiterProfile` y `PublicRecProfile`.
  - `[innerHTML]` está estrictamente prohibido para contenido generado por usuarios (posts, comentarios, biografías y mensajes de usuario permanecen con interpolación plana `{{ ... }}`). Únicamente se admite en respuestas y diagnósticos del asistente IA mediante `AiMarkdownPipe` (`| aiMarkdown`), que **escapa obligatoriamente todos los caracteres HTML (`&`, `<`, `>`, `"`, `'`) antes** de transformar sintaxis Markdown controlada (`**negrita**`, `*cursiva*`, `` `código` ``, viñetas `- ` / `* ` a `• ` y `\n` a `<br>`) y devolver `SafeHtml` con `DomSanitizer.bypassSecurityTrustHtml(...)`. Zero usos de `outerHTML`, `document.write` o `eval`, y todos los enlaces `<a target="_blank">` incluyen obligatoriamente `rel="noopener noreferrer"`.
- **Guards (`authGuard`, `guestGuard`, `roleGuard`):**
  - `authGuard`: Permite el paso si existe `authService.getToken()`; de lo contrario redirige a `/login`.
  - `guestGuard`: Protege `/login` y `/register`; si el usuario ya tiene token, lo redirige a `/feed`.
  - `roleGuard(...allowedRoles)`: Verifica token y comprueba si el rol almacenado (`getStoredRole()`) está dentro de `allowedRoles`; si intenta acceder a una ruta de otro segmento, lo redirige de forma segura a `/feed`.
- **Flujo de Onboarding y Verificación Organizacional (OTP):**
  - Tras autenticarse en `Login` o `Register`, si el perfil del segmento aún no existe o está incompleto, se redirige a `/onboarding/complete-profile`, donde se abre automáticamente el modal de creación inicial (`isFirstTimeOnboarding = signal(true)`).
  - Mientras `POSTULANT` se activa de inmediato al completar su perfil, los roles `RECRUITER` (validación de RUC de 11 dígitos que inicia con 10 o 20) e `INSTITUTION` (validación de dominio educativo) requieren verificar un **código OTP de 6 dígitos** (`POST /api/profiles/organization/verify` y `/resend-code`).

---

## 4. Sistema de Diseño y Paleta de Colores Real

UNEXT posee una identidad visual limpia estilo red profesional moderna (inspirada en LinkedIn + guía propia UNEXT). Coexisten tokens definidos en `tailwind.config.js` con valores hexadecimales arbitrarios de Tailwind en las plantillas que deben respetarse estrictamente para mantener coherencia visual.

### Paleta de Colores Exacta

| Propósito / Token | Clase Tailwind Config (`tailwind.config.js`) | Clases Arbitrarias Usadas en Plantillas | Valor Hexadecimal |
| :--- | :--- | :--- | :--- |
| **Azul Primario UNEXT** | `bg-primary`, `text-primary` | `bg-[#274DEA]`, `text-[#274DEA]`, `border-[#274DEA]` | `#2C4DE6` (config) / **`#274DEA`** (predominante en UI) |
| **Azul Primario Hover** | `hover:bg-primary-hover` | `hover:bg-[#1E3BB8]` | `#2440C0` (config) / **`#1E3BB8`** (UI) |
| **Azul Primario Oscuro (Gradientes Auth)** | — | `to-[#11247A]` | **`#11247A`** |
| **Azul Primario Suave** | `bg-primary-soft` | `bg-[#274DEA]/10`, `bg-[#DBEAFE]` | `#E8EEFF` / `#DBEAFE` |
| **Celeste Secundario** | `bg-secondary`, `bg-secondary-soft` | `text-[#8EB9FC]`, `bg-[#8EB9FC]/20` | `#8EBAF9` / **`#8EB9FC`** |
| **Lavanda / IA & Match** | `bg-lavender`, `bg-lavender-soft` | `bg-[#C3A7FF]`, `hover:bg-[#B392F8]`, `text-[#2E1065]` | **`#C3A7FF`** (fondo) / **`#2E1065`** (texto profundo IA) |
| **Verde Institucional / Acreditación** | `text-accent` | `bg-[#059669]`, `hover:bg-[#047857]`, `bg-[#ECFDF5]` | **`#059669`** (institucional) / **`#ECFDF5`** (fondo suave) |
| **Verde Éxito / Validado** | `bg-success`, `bg-success-soft` | `bg-[#10B981]`, `bg-[#DCFCE7]`, `text-[#10B981]` | `#12B886` (config) / **`#10B981`** (UI) |
| **Ámbar Advertencia / Pendiente / Pin** | `bg-warning`, `bg-warning-soft` | `bg-[#FEF3C7]`, `text-[#F59E0B]`, `text-[#B45309]` | **`#F59E0B`** (icono) / **`#B45309`** (texto) / **`#FEF3C7`** (fondo) |
| **Rojo Destructivo / Error** | `bg-danger`, `bg-danger-soft` | `bg-[#EF4444]`, `hover:bg-[#DC2626]`, `bg-[#FEE2E2]` | `#F24443` (config) / **`#EF4444`** (UI) |
| **Superficie / Fondo de Página** | `bg-surface` | `bg-[#F8FAFC]`, `bg-[#F4F2EE]/60` | `#F7F8FC` / **`#F8FAFC`** |
| **Texto Principal (Ink)** | `text-ink` | `text-gray-900` | `#0F1217` / `#111827` |
| **Texto Secundario (Muted)** | `text-ink-muted` | `text-[#6B7280]` | **`#6B7280`** |
| **Bordes / Líneas Divisoras** | `border-line` | `border-gray-200`, `border-gray-200/80`, `border-gray-100` | `#E6E8EE` / `#E5E7EB` |

### Tipografía
- **Fuente Global Real:** `'Montserrat', sans-serif` (importada de Google Fonts en `src/styles.css` con pesos `400;500;600;700` y aplicada a `html, body`). *(Nota: `tailwind.config.js` declara `Inter` en `fontFamily.sans`, pero la regla global de `src/styles.css` aplica `Montserrat` en toda la aplicación).*
- **Jerarquía de Tamaños Recurrentes (Arbitrary Pixel Sizes):**
  - Títulos principales (H1 de página/auth): `text-[28px] font-bold text-gray-900` o `text-2xl sm:text-3xl font-extrabold tracking-tight`.
  - Títulos de sección / modales (H2/H3): `text-[18px] font-bold text-gray-900` o `text-[15px] font-bold`.
  - Cuerpo de texto y posts: `text-[14px]` o `text-[13px]` con `leading-relaxed`.
  - Subtítulos y metadatos: `text-[12px] text-[#6B7280]` o `text-[11px]`.
  - Badges y píldoras: `text-[10px] font-bold uppercase tracking-wider`.
  - Códigos (RUC, código de alumno, dominios, OTP): `font-mono`.

### Componentes Visuales y Clases Globales (`src/styles.css`)
- **Botones Oficiales (`@layer components`):**
  - `.btn-primary`: Botón azul principal (`bg-primary text-white rounded-lg px-4 py-2.5 text-sm font-semibold shadow-md shadow-primary/20 hover:bg-primary-hover`).
  - `.btn-secondary`: Botón blanco con borde azul (`border border-primary/20 bg-white text-primary hover:bg-primary-soft`).
  - `.btn-match`: Botón para acciones de **Inteligencia Artificial / Match** (`bg-[#C3A7FF] hover:bg-[#B392F8] text-[#2E1065] font-semibold rounded-xl px-4 py-2.5`).
  - `.btn-institutional`: Botón verde esmeralda para acreditaciones y acciones institucionales (`bg-[#059669] hover:bg-[#047857] text-white font-semibold rounded-xl px-4 py-2.5`).
  - `.btn-destructive`: Botón rojo de eliminación/rechazo (`bg-[#EF4444] hover:bg-[#DC2626] text-white font-semibold rounded-xl px-4 py-2.5`).
- **Tarjetas y Pestañas Estandarizadas:**
  - `.unext-card`: Superficie principal unificada (`bg-white rounded-2xl border border-gray-200/80 shadow-sm`).
  - `.unext-tabs`: Contenedor de pestañas segmentadas (`flex items-center gap-1.5 overflow-x-auto no-scrollbar`).
  - Se conserva `.card` (`rounded-xl border border-line bg-white shadow-card`) como soporte heredado.
- **Campos de Formulario:**
  - Clase `.field` o patrón `w-full px-4 py-3 bg-white border border-gray-200 rounded-xl text-[15px] text-gray-900 placeholder-[#6B7280]/60 focus:outline-none focus:border-[#274DEA] focus:ring-2 focus:ring-[#274DEA]/15 transition-all`.
- **Badges de Estado e Icono:**
  - `.badge-verified` (`bg-[#ECFDF5] text-[#059669]` + SVG check), `.badge-important` (`bg-[#FEF3C7] text-[#B45309]` + SVG pin), `.badge-ai` (`bg-[#C3A7FF]/35 text-[#2E1065]` + SVG spark/rayo).
  - `.icon-badge-success` (`bg-[#DCFCE7] text-[#10B981]`), `.icon-badge-warning` (`bg-[#FEF3C7] text-[#F59E0B]`), `.icon-badge-info` (`bg-[#DBEAFE] text-[#274DEA]`), `.icon-badge-error` (`bg-[#FEE2E2] text-[#EF4444]`).
- **Jerarquía de Capas (`z-index`), Modales y Animaciones (`src/styles.css`):**
  - `html`: `scrollbar-gutter: stable;` para mantener un ancho constante entre páginas con scroll vertical y vistas de altura fija (`JobSearch`, `Messages`).
  - `Navbar`: `sticky top-0 z-40` (montado como shell persistente en `app.html` con `.unext-static-navbar` y `font-medium` constante en enlaces; incluye Menú Hamburguesa `< lg` con `.animate-drawer-in` y Bento Menu 3×3 para accesos IA).
  - `AiChatWidget`: `fixed bottom-5 right-5 z-40` (`.unext-static-ai-fab` / `.unext-static-ai-panel`, nunca se solapa con notificaciones ni modales).
  - `Toast` (`app-toast` global): `fixed top-20 right-4 sm:right-6 z-50` (`.unext-static-toast`) con `.animate-toast-in` (`slideInRight`), `.animate-toast-out` (`fadeOutRight` 200 ms) y `.animate-toast-progress`.
  - Modales: Backdrop `fixed inset-0 z-50 ... animate-modal-backdrop` fuera de `<main>` (evitando conflictos de stacking con `view-transition-name: page-content`) y contenedor `.animate-modal-panel` (escala suave `0.96 -> 1`), con tarjetas animables vía `.animate-card-enter` y soporte para `prefers-reduced-motion`.
- **Layouts y Breakpoints Responsivos:**
  - Contenedor principal: `max-w-7xl mx-auto px-4 sm:px-6 lg:px-8`.
  - Breakpoints estándar de Tailwind: `sm` (`640px`), `md` (`768px`), `lg` (`1024px`, usado para el grid de 3 columnas `lg:grid-cols-12` con `lg:col-span-3` + `lg:col-span-6` + `lg:col-span-3`), y `xl` (`1280px`, usado en `.job-split` `xl:grid-cols-[minmax(0,0.9fr)_minmax(0,1.1fr)]` y `window.matchMedia('(min-width: 1280px)')` en `JobSearch`).

### Identidad de Marca, Favicon y Títulos Dinámicos
- **Favicon e Isotipo Oficial (`public/`):** `public/favicon.svg` se enlaza desde `src/index.html` mediante `<link rel="icon" type="image/svg+xml" href="favicon.svg" />` (sin `favicon.ico`). El isotipo oficial `public/unext-isotipo.svg` reemplaza los antiguos cuadros de letra `"U"` en `Navbar` (`navbar.html`), `Login` (`login.html`) y `Register` (`register.html`).
- **Títulos de Pestaña (`UnextTitleStrategy`):** Registrada globalmente en `app.config.ts` mediante `{ provide: TitleStrategy, useClass: UnextTitleStrategy }`. Formatea todas las rutas definidas en `app.routes.ts` estrictamente con barra vertical simple (`<Nombre de sección> | UNEXT`, o `UNEXT | Talento universitario` cuando no hay título de ruta; sin guiones dobles, rayas largas ni emojis). Las vistas de detalle dinámico (`PublicPosProfile`, `PublicRecProfile`, `PublicInstProfile` y `JobSearch` al seleccionar vacante) inyectan `Title` de `@angular/platform-browser` junto con `formatUnextTitle()` para actualizar la pestaña con el nombre del perfil o vacante.

---

## 5. Mapa de Rutas, Funcionalidades por Segmento e Integración de IA

### Mapa Completo de Rutas (`src/app/app.routes.ts`)
*(Todas las rutas de páginas utilizan carga diferida mediante `loadComponent` para mantener el bundle inicial ligero y respetar los presupuestos de `angular.json`).*

| Ruta | Guards / Condición (`canMatch` / `canActivate`) | Componente | Descripción |
| :--- | :--- | :--- | :--- |
| `''` | — | Redirección a `'feed'` | Ruta raíz (`pathMatch: 'full'`). |
| `'login'` | `guestGuard` | `Login` | Inicio de sesión unificado con verificación posterior del perfil por rol. |
| `'register'` | `guestGuard` | `Register` | Registro de cuenta con selector de segmento (`POSTULANT`, `RECRUITER`, `INSTITUTION`). |
| `'feed'` (y alias `'dashboard'`) | `authGuard` | `Dashboard` | Muro social multimedia (posts temporales de 7 días o permanentes fijados) y paneles laterales dinámicos según el rol activo. |
| `'profile/me'` | `authGuard` + `canMatch` por rol | `InstitutionProfile` / `RecruiterProfile` / `PostulantProfile` | Perfil propio editable del usuario autenticado según su segmento. |
| `'onboarding/complete-profile'` | `authGuard` + `canMatch` por rol | `InstitutionProfile` / `RecruiterProfile` / `PostulantProfile` | Flujo obligatorio para completar datos de perfil tras el registro inicial. |
| `'profile/view/postulant/:id'` | `authGuard` | `PublicPosProfile` | Vista pública del perfil de un postulante (CV, Top Skills, sellos y botón Conectar). |
| `'profile/view/recruiter/:id'` | `authGuard` | `PublicRecProfile` | Vista pública de una empresa (vacantes activas, comunicados, conectar/seguir). |
| `'profile/view/institution/:id'` | `authGuard` | `PublicInstProfile` | Vista pública de una universidad/instituto (comunicados oficiales, conectar/seguir). |
| `'profile/view/:role/:id'` | `authGuard` | `PublicPosProfile` | Ruta comodín parametrizada por rol para visualización de perfiles públicos. |
| `'directory'` (y alias `'network'`, `'red'`) | `authGuard` | `Network` | Gestión de red profesional: invitaciones recibidas/enviadas, conexiones, siguiendo y recomendaciones filtrables por segmento. |
| `'jobs'` | `authGuard` + `canMatch` (`RECRUITER`) | `RecruiterJobs` | Si un reclutador navega a `/jobs`, abre directamente su centro de vacantes. |
| `'jobs'` | `authGuard` + `roleGuard('POSTULANT')` | `JobSearch` | Buscador de empleos y pestaña "Afines a mi perfil" para postulantes (bloqueado para `INSTITUTION`). |
| `'recruiter/jobs'` (y alias `'agreements'`) | `authGuard` + `roleGuard('RECRUITER')` | `RecruiterJobs` | Panel del reclutador con 3 modos: Mis Vacantes (ATS), Convenios Emitidos (`?tab=agreements`) y Explorador de Mercado (`?tab=market`). |
| `'institution/services'` (y alias `validations`, `servicios`, `sede`, `portal`) | `authGuard` + `roleGuard('INSTITUTION')` | `InstitutionPortal` | Centro de Gestión Académica con 4 servicios: Acreditar Alumnos, Validar Habilidades, Convenios Corporativos y Métricas de Empleabilidad. |
| `'messages'` | `authGuard` | `Messages` | Mensajería directa entre contactos conectados (soporta deep-link `?con=<userId>`). |
| `'notifications'` | `authGuard` | `Notifications` | Centro de alertas categorizadas (`ALL`, `UNREAD`, `JOBS`, `ACADEMIC`, `FEED`) con navegación contextual por rol. |
| `'**'` | — | Redirección a `'feed'` | Fallback para rutas desconocidas. |

### Funcionalidades Implementadas por Segmento

1. **Segmento `POSTULANT` (Estudiantes y Egresados):**
   - Creación y edición de perfil con foto (400×400), portada personalizada o autogenerada (1584×396), CV en PDF/Word con previsualización embebida (`ProfileCvCard`), y gestión de habilidades técnicas (`BASICO`, `INTERMEDIO`, `AVANZADO`) con selección de hasta **3 Aptitudes Principales (Top Skills ★)**.
   - Solicitud de verificación académica (`STUDENT` con código/ciclo/correo institucional o `GRADUATE` con documento de sustento) y solicitud de validación institucional por habilidad con adjunto de evidencia.
   - Publicación en el Feed con límite de hasta **3 publicaciones importantes** permanentes.
   - Búsqueda de vacantes (`JobSearch`), filtro por recomendaciones afines, descarte de ofertas y postulación en 1 clic.

2. **Segmento `RECRUITER` (Empresas):**
   - Onboarding corporativo con validación de RUC peruano (`^(10|20)\d{9}$`) y flujo de verificación mediante **código OTP de 6 dígitos**.
   - Publicación en el Feed con límite de hasta **5 publicaciones importantes** permanentes.
   - Gestión integral de vacantes (`RecruiterJobs`): creación, edición, cierre de ofertas y autocompletado de habilidades sugeridas (`/api/recruiter/skills/suggestions`).
   - Embudo de selección de candidatos (ATS) filtrable por estado (`RECEIVED`, `UNDER_REVIEW`, `ACCEPTED`, `REJECTED`), carrera, ciclo mínimo y habilidad; vista expandida del perfil/CV del candidato; checklist local de entrevista; apertura automática de conexión y chat al pasar a `UNDER_REVIEW`; y emisión de **Convenios de Prácticas Preprofesionales** (con adjunto PDF/Word) cuando la vacante es `TRAINEE` y el alumno está verificado por su universidad.

3. **Segmento `INSTITUTION` (Universidades e Institutos):**
   - Onboarding institucional con limpieza de dominio educativo y verificación por **código OTP de 6 dígitos**.
   - Publicación de comunicados oficiales en el Feed con límite de hasta **6 publicaciones importantes** permanentes.
   - **Centro de Gestión Académica (`InstitutionPortal`):**
     - *Acreditar Alumnos:* Cruza `GET /api/institution/students/pending` con los perfiles públicos para mostrar código, carrera, ciclo y evidencia, permitiendo aprobar o rechazar vinculaciones (`PATCH /api/institution/students/{id}/verify`).
     - *Validar Habilidades:* Revisión de evidencias y aprobación/rechazo de competencias técnicas (`PATCH /api/institution/validations/{id}/status`).
     - *Convenios Corporativos:* Revisión, descarga y firma/rechazo de convenios emitidos por empresas (`PATCH /api/institution/agreements/{id}/status`).
     - *Métricas de Empleabilidad:* Dashboard analítico filtrable por carrera que consume `/api/institution/dashboard/demand-by-career`, `/summary` y `/top-companies`.

---

### Sistema de Publicaciones Importantes, Edición Directa y Multimedia (`CreatePostModal` + `FeedService`)

- **Contrato Normalizado (`feed.model.ts` y `feed.service.ts`):**
  - `FeedService` consume `/api/feed`, `/api/feed/{postId}` (`PUT` con `FeedPostUpdateRequest`), `/api/feed/{postId}/important` (`PATCH` enviando `FeedPostImportantRequest { isImportant }` cuando corresponde) y `/api/feed/{postId}` (`DELETE`).
  - Toda respuesta recibida se normaliza en `FeedService.normalizePost()` asegurando `isImportant: Boolean(raw.isImportant ?? raw.important)`, `mediaUrls: Array.isArray(...) ? ... : []` y `expiresAt: normalizedImportant ? null : raw.expiresAt`.
  - Límites de publicaciones importantes permanentes centralizados en `maxImportantPostsForRole(role)`: **`3` (`POSTULANT`)**, **`5` (`RECRUITER`)** y **`6` (`INSTITUTION`)**.
- **Modal Reutilizable (`src/app/shared/components/create-post-modal/create-post-modal.ts` y `.html`):**
  - Componente `CreatePostModal` (`<app-create-post-modal>`) que soporta creación y edición (`editingPost`) con el sistema de diseño UNEXT (`rounded-2xl`, `backdrop-blur-xs`, `.btn-primary`, badges ámbar `#FEF3C7`/`#B45309` y SVGs inline).
  - Permite redactar texto (máx. `3000` caracteres), adjuntar hasta 4 archivos procesados con `processFeedMediaFileDetailed()` (barra de progreso, badge de formato/peso optimizado y vista previa inmediata) y alternar **"Destacar como Publicación Importante (Permanente)"** mostrando cupos usados vs. disponibles según el rol.
- **Integración en Perfiles Propios, Perfiles Públicos y Dashboard:**
  - `PostulantProfile`, `RecruiterProfile` e `InstitutionProfile` abren `CreatePostModal` directamente desde *"Crear publicación"* (sin redirigir a `/feed`), separan limpiamente las pestañas **Publicaciones Importantes** (permanentes) vs. **Publicaciones Recientes** (7 días), y ofrecen acciones reactivas en Signals para **crear, editar, destacar/quitar destacado y eliminar** sin recargar la página.
  - `PublicPosProfile`, `PublicRecProfile` y `PublicInstProfile` muestran la separación entre destacadas (badge dorado/ámbar) y recientes, seleccionando automáticamente la pestaña `'NORMAL'` cuando el perfil visitado solo tiene actividad reciente.
  - `Dashboard` utiliza `processFeedMediaFileDetailed()` en el compositor del feed e incorpora `CreatePostModal` para editar publicaciones propias en línea junto a los botones de fijar y eliminar.

---

### Integración Oficial de IA Generativa y Chat por Voz (Implementado)

El frontend consume exclusivamente los endpoints REST bajo `/api/agent/**` (nunca `/mcp`), aprovechando `jwtInterceptor` para adjuntar automáticamente el token JWT.

1. **Capa Core (`src/app/core/models/agent.model.ts` y `src/app/core/services/agent.service.ts`):**
   - Modelos estrictos que espejan los DTOs del backend: `AgentChatRequest`/`AgentChatResponse`, `VoiceChatResponse` (`{ transcript, reply }`), `BioOptimizeRequest`/`BioOptimizeResponse`, `TalentAnalysisRequest`/`TalentAnalysisResponse`, `JobDesignRequest`/`JobBlueprintSuggestion`, `JobSuggestionListResponse`, `EmployabilityInsightsRequest`/`EmployabilityInsightsResponse` y `AgentUiMessage` (con campo opcional `isVoice?: boolean`).
   - `AgentService` (`providedIn: 'root'`) expone `isLoading`, `error`, `pendingJobBlueprint` (`setPendingJobBlueprint` / `consumePendingJobBlueprint`) y los métodos:
     - `chat(message)` → `POST /api/agent/chat`
     - `sendVoiceMessage(audioBlob, filename = 'audio.webm')` → envía `FormData` con el campo `'audio'` hacia `POST ${environment.apiUrl}/agent/voice` sin establecer manualmente la cabecera `Content-Type` (el navegador adjunta el `multipart/form-data` boundary automáticamente).
     - `suggest(message)` → `POST /api/agent/suggest`
     - `optimizeBio(bio)` → `POST /api/agent/optimize-bio`
     - `analyzePostulantTalent(req?)` → `POST /api/agent/postulant/talent-analysis`
     - `designJob(prompt)` → `POST /api/agent/recruiter/design-job`
     - `generateEmployabilityInsights(req?)` → `POST /api/agent/institution/employability-insights`

2. **Asistente IA Flotante con Voz Multiplataforma (`src/app/shared/components/ai-chat-widget/`):**
   - Montado globalmente de forma persistente en `app.ts` / `app.html` (`<app-ai-chat-widget />` vía `@defer (on immediate)` en `bottom-5 right-5 z-40`) y visible únicamente cuando `showNavbar()` está activo (`authService.session()?.token` fuera de `/login` y `/register`), mientras la pila global de notificaciones `<app-toast />` se posiciona en `top-20 right-4 sm:right-6 z-50` sin solapamiento.
   - **Chat de Texto y Renderizado Markdown Seguro (`AiMarkdownPipe`):** Sugerencias rápidas diferenciadas para `POSTULANT`, `RECRUITER` e `INSTITUTION`, historial en sesión con reinicio reactivo al cambiar `userId` (`effect()`) y errores normalizados con `readApiError()`. Las burbujas del usuario se mantienen en texto plano (`{{ msg.content }}`), mientras que las respuestas del asistente se formatean mediante `[innerHTML]="msg.content | aiMarkdown"` (sin `whitespace-pre-wrap`, ya que el pipe convierte `\n` en `<br>` tras escapar cualquier HTML crudo). Igualmente aplicado en los resúmenes/listas IA de `Dashboard` y `InstitutionPortal`.
   - **Entrada por Voz Multiplataforma (Windows, macOS, Linux):**
     - Signals de estado: `isRecording`, `recordingSeconds` (con `formattedRecordingTime`, límite de `120s` / `10 MB`), `voiceError` e `isProcessingVoice`.
     - Detección dinámica de formato: `MediaRecorder.isTypeSupported('audio/webm') ? 'audio/webm' : 'audio/mp4'`, enviando extensión `.webm` en Chrome/Edge/Firefox y `.mp4` en Safari (macOS/iOS), con fallback seguro a `new MediaRecorder(stream)` si el constructor rechaza la opción de códec.
     - Solicita micrófono mediante `navigator.mediaDevices.getUserMedia({ audio: true })`, muestra indicador pulsante rojo (`bg-[#EF4444] animate-pulse`) con contador de tiempo y botones de cancelar o detener/enviar.
     - Al detener/enviar o cancelar, libera todas las pistas del dispositivo (`stream.getTracks().forEach(t => t.stop())`), llama a `agentService.sendVoiceMessage(...)`, muestra `res.transcript` como burbuja del usuario acompañada de un SVG inline de micrófono (`isVoice: true`) y agrega `res.reply` como respuesta del asistente.
   - **Lectura Opcional en Voz Alta (TTS):** Botón discreto de altavoz (SVG inline) en cada mensaje del asistente (`speakingMessageId`) usando `window.speechSynthesis` y `SpeechSynthesisUtterance` con preferencia de voz en español (`es-PE`, luego `es-ES` u otras `es*`).
   - **Prevención de Fugas y Sincronización con Zone.js:** Limpia `MediaRecorder`, `MediaStream`, temporizadores, suscripción HTTP de voz y `window.speechSynthesis.cancel()` en `DestroyRef.onDestroy`, cierre del widget (`toggleOpen()`) y cambio de sesión (`effect()`). Los callbacks nativos de `MediaRecorder` y `SpeechSynthesisUtterance` ejecutan actualizaciones de signals dentro de `NgZone.run(...)`.

3. **Optimizador de Biografía/Descripción (`src/app/shared/components/bio-optimizer-button/`):**
   - Componente `.btn-match` reutilizable (`BioOptimizerButton`) que consulta `POST /api/agent/optimize-bio`, muestra `keyImprovements` y permite aplicar o descartar antes de guardar en `PostulantProfile` (`form.bio`), `RecruiterProfile` (`form.description`) e `InstitutionProfile` (`form.description`).

4. **Integración por Segmento en Vistas Principales:**
   - **Dashboard (`src/app/pages/dashboard/dashboard.ts` y `dashboard.html`):** `handleHeaderIntelligentAction()` conectado por rol: `POSTULANT` (`openAiAnalysis` / `runTalentAnalysis`), `RECRUITER` (`openRecruiterJobOptimizer` / `generateBlueprintFromPrompt` + transferencia por `copyBlueprintAndGoToJobs` hacia `/recruiter/jobs`) e `INSTITUTION` (`openInstitutionInsightsModal` / `runInstitutionInsights`).
   - **Centro de Vacantes del Reclutador (`src/app/pages/jobs/recruiter/recruiter-jobs.ts`):** Consume `consumePendingJobBlueprint()` al iniciar y ofrece el asistente `"Asistir con IA"` (`toggleAiJobAssistant`, `generateJobDraftWithAi`, `applyJobBlueprintToForm`) dentro del modal de vacantes.
   - **Portal de Institución (`src/app/pages/institution/institution-portal.ts`):** Tarjeta *"Diagnóstico de Empleabilidad IA"* en la pestaña `analytics`, conectada a `generateAiEmployabilityInsights()` y sincronizada con `selectedAnalyticsCareer()`.
   - **Puntos pendientes / extensibles en el futuro:** El widget `"Radar de Talento IA"` en `Dashboard` (`dashboard.html`) y el campo `matchingHint` en `RecruiterApplicationItem` (`src/app/core/models/job.model.ts`) permanecen preparados para enriquecimiento adicional con scoring semántico.

---

## 6. Regla Permanente de Mantenimiento de Memoria (`AGENTS.md`)

- **Actualización Obligatoria Tras Cada Cambio:** Siempre que se implemente una nueva funcionalidad, se agreguen o eliminen servicios, componentes, rutas o contratos de API, o se realice una refactorización significativa en `Unext-WebApplication`, **es obligatorio actualizar este archivo `AGENTS.md`** antes de dar por cerrada la tarea.
- El contenido actualizado debe reflejar **únicamente código real inspeccionado** en el repositorio (nombres exactos de clases, rutas, endpoints, señales, utilidades y decisiones arquitectónicas), manteniendo este documento como la fuente de verdad técnica y memoria operativa del proyecto.
