import { CommonModule } from '@angular/common';
import {
  Component,
  NgZone,
  computed,
  effect,
  inject,
  input,
  output,
  signal,
  untracked
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { UserRole } from '../../../core/models/auth.model';
import { FeedPostResponse, maxImportantPostsForRole } from '../../../core/models/feed.model';
import { FeedService } from '../../../core/services/feed.service';
import { readApiError } from '../../../core/utils/api-error';
import {
  estimateDataUrlBytes,
  formatBytes,
  isVideoUrl,
  processFeedMediaFileDetailed
} from '../../../core/utils/file-media';
import { initials } from '../../../core/utils/format';

export interface PostModalMediaItem {
  dataUrl: string;
  type: 'image' | 'gif' | 'video';
  name: string;
  formatBadge: string;
  sizeLabel: string;
  originalSizeLabel?: string;
  wasCompressed: boolean;
}

@Component({
  selector: 'app-create-post-modal',
  standalone: true,
  imports: [CommonModule, FormsModule],
  templateUrl: './create-post-modal.html'
})
export class CreatePostModal {
  private readonly feedService = inject(FeedService);
  private readonly ngZone = inject(NgZone);

  readonly MAX_ATTACHMENTS = 4;

  isOpen = input<boolean>(false);
  userRole = input<UserRole>('POSTULANT');
  authorName = input<string>('Mi Cuenta');
  authorHeadline = input<string>('');
  authorAvatarUrl = input<string | null | undefined>(null);
  importantPostsCount = input<number>(0);
  maxImportantPosts = input<number | null>(null);
  editingPost = input<FeedPostResponse | null>(null);

  closed = output<void>();
  postCreated = output<FeedPostResponse>();
  postUpdated = output<FeedPostResponse>();

  content = '';
  isImportant = false;

  selectedMedia = signal<PostModalMediaItem[]>([]);
  isProcessingMedia = signal(false);
  mediaProgressText = signal('');
  mediaProgressPercent = signal<number | null>(null);
  isSubmitting = signal(false);
  errorMessage = signal<string | null>(null);

  isEditMode = computed(() => Boolean(this.editingPost()));
  effectiveMaxImportant = computed(
    () => this.maxImportantPosts() ?? maxImportantPostsForRole(this.userRole())
  );
  canMarkImportant = computed(
    () => Boolean(this.editingPost()?.isImportant) || this.importantPostsCount() < this.effectiveMaxImportant()
  );
  remainingImportantSlots = computed(() =>
    Math.max(0, this.effectiveMaxImportant() - this.importantPostsCount())
  );
  authorInitials = computed(() => initials(this.authorName(), 'U'));
  rolePlaceholder = computed(() => {
    switch (this.userRole()) {
      case 'RECRUITER':
        return 'Comparte una convocatoria, novedad corporativa, evento o logro de tu empresa...';
      case 'INSTITUTION':
        return 'Comparte un comunicado académico, convocatoria institucional o logro estudiantil...';
      default:
        return 'Comparte un avance de proyecto, logro académico o reflexión profesional...';
    }
  });

  constructor() {
    effect(() => {
      const open = this.isOpen();
      const post = this.editingPost();
      untracked(() => {
        if (!open) return;

        this.errorMessage.set(null);
        this.isProcessingMedia.set(false);
        this.mediaProgressText.set('');
        this.mediaProgressPercent.set(null);

        if (post) {
          this.content = post.content || '';
          this.isImportant = Boolean(post.isImportant);
          this.selectedMedia.set(
            (post.mediaUrls || []).map((url, idx) => this.mapExistingMediaUrl(url, idx))
          );
        } else {
          this.content = '';
          this.isImportant = false;
          this.selectedMedia.set([]);
        }
      });
    });
  }

  async onMediaSelected(event: Event): Promise<void> {
    const inputEl = event.target as HTMLInputElement;
    const files = inputEl.files;
    if (!files || files.length === 0) return;

    const current = this.selectedMedia();
    if (current.length + files.length > this.MAX_ATTACHMENTS) {
      this.errorMessage.set(`Puedes adjuntar un máximo de ${this.MAX_ATTACHMENTS} archivos por publicación.`);
      inputEl.value = '';
      return;
    }

    this.errorMessage.set(null);
    this.isProcessingMedia.set(true);

    for (const file of Array.from(files)) {
      this.mediaProgressText.set(`Procesando ${file.name}...`);
      this.mediaProgressPercent.set(null);

      try {
        const processed = await processFeedMediaFileDetailed(file, (progress) => {
          this.ngZone.run(() => {
            this.mediaProgressText.set(progress.message);
            this.mediaProgressPercent.set(progress.percent ?? null);
          });
        });

        const badge = this.formatBadgeForMime(processed.mimeType, processed.mediaType);
        this.selectedMedia.update((list) => [
          ...list,
          {
            dataUrl: processed.dataUrl,
            type: processed.mediaType,
            name: file.name,
            formatBadge: badge,
            sizeLabel: processed.optimizedSizeLabel,
            originalSizeLabel: processed.originalSizeLabel,
            wasCompressed: processed.wasCompressed
          }
        ]);
      } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : 'Archivo multimedia no válido.';
        this.errorMessage.set(msg);
      }
    }

    this.isProcessingMedia.set(false);
    this.mediaProgressText.set('');
    this.mediaProgressPercent.set(null);
    inputEl.value = '';
  }

  removeMedia(index: number): void {
    this.selectedMedia.update((list) => list.filter((_, i) => i !== index));
  }

  toggleImportantChoice(): void {
    if (!this.isImportant && !this.canMarkImportant()) {
      this.errorMessage.set(
        `Ya alcanzaste tu límite máximo de ${this.effectiveMaxImportant()} publicaciones importantes. Desmarca una antes de destacar otra.`
      );
      return;
    }
    this.errorMessage.set(null);
    this.isImportant = !this.isImportant;
  }

  handleClose(): void {
    if (this.isSubmitting() || this.isProcessingMedia()) {
      return;
    }
    this.closed.emit();
  }

  handleSubmit(): void {
    const cleanContent = this.content.trim();
    if (!cleanContent) {
      this.errorMessage.set('Escribe el contenido de tu publicación antes de continuar.');
      return;
    }

    if (this.isImportant && !this.canMarkImportant()) {
      this.errorMessage.set(
        `Ya alcanzaste el límite de ${this.effectiveMaxImportant()} publicaciones importantes para tu segmento.`
      );
      return;
    }

    this.errorMessage.set(null);
    this.isSubmitting.set(true);

    const mediaUrls = this.selectedMedia().map((m) => m.dataUrl);
    const currentEditing = this.editingPost();

    if (currentEditing) {
      this.feedService
        .updatePost(currentEditing.id, {
          content: cleanContent,
          mediaUrls,
          isImportant: this.isImportant
        })
        .subscribe({
          next: (updated) => {
            this.isSubmitting.set(false);
            this.postUpdated.emit({
              ...updated,
              authorAvatarUrl: updated.authorAvatarUrl || this.authorAvatarUrl() || undefined,
              authorHeadline: updated.authorHeadline || this.authorHeadline() || ''
            });
            this.closed.emit();
          },
          error: (err) => {
            this.isSubmitting.set(false);
            this.errorMessage.set(readApiError(err, 'No se pudo actualizar la publicación.'));
          }
        });
      return;
    }

    this.feedService
      .createPost({
        content: cleanContent,
        mediaUrls: mediaUrls.length > 0 ? mediaUrls : undefined,
        isImportant: this.isImportant
      })
      .subscribe({
        next: (created) => {
          this.isSubmitting.set(false);
          this.postCreated.emit({
            ...created,
            authorAvatarUrl: created.authorAvatarUrl || this.authorAvatarUrl() || undefined,
            authorHeadline: created.authorHeadline || this.authorHeadline() || ''
          });
          this.closed.emit();
        },
        error: (err) => {
          this.isSubmitting.set(false);
          this.errorMessage.set(readApiError(err, 'No se pudo publicar en tu perfil.'));
        }
      });
  }

  private mapExistingMediaUrl(url: string, index: number): PostModalMediaItem {
    const bytes = estimateDataUrlBytes(url);
    const isVideo = isVideoUrl(url);
    const isGif = url.startsWith('data:image/gif') || /\.gif$/i.test(url);
    const isWebp = url.startsWith('data:image/webp') || /\.webp$/i.test(url);

    return {
      dataUrl: url,
      type: isVideo ? 'video' : isGif ? 'gif' : 'image',
      name: `Adjunto ${index + 1}`,
      formatBadge: isVideo ? 'VIDEO' : isGif ? 'GIF' : isWebp ? 'WEBP' : 'IMG',
      sizeLabel: bytes > 0 ? formatBytes(bytes) : 'Adjunto',
      wasCompressed: false
    };
  }

  private formatBadgeForMime(mimeType: string, mediaType: 'image' | 'gif' | 'video'): string {
    if (mediaType === 'gif') return 'GIF';
    if (mediaType === 'video') return mimeType.includes('webm') ? 'WEBM' : 'VIDEO';
    if (mimeType.includes('webp')) return 'WEBP';
    if (mimeType.includes('jpeg')) return 'JPEG';
    return 'IMG';
  }
}
