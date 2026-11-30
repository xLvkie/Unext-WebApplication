import {
  Component,
  DestroyRef,
  ElementRef,
  NgZone,
  computed,
  effect,
  inject,
  signal,
  untracked,
  viewChild
} from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { Subscription } from 'rxjs';
import { UserRole } from '../../../core/models/auth.model';
import { AgentUiMessage } from '../../../core/models/agent.model';
import { AgentService } from '../../../core/services/agent.service';
import { AuthService } from '../../../core/services/auth.service';
import { readApiError } from '../../../core/utils/api-error';
import { roleLabel } from '../../../core/utils/labels';
import { AiMarkdownPipe } from '../../pipes/ai-markdown.pipe';

@Component({
  selector: 'app-ai-chat-widget',
  standalone: true,
  imports: [CommonModule, FormsModule, AiMarkdownPipe],
  templateUrl: './ai-chat-widget.html'
})
export class AiChatWidget {
  private readonly authService = inject(AuthService);
  private readonly agentService = inject(AgentService);
  private readonly destroyRef = inject(DestroyRef);
  private readonly ngZone = inject(NgZone);

  private readonly scroller = viewChild<ElementRef<HTMLElement>>('chatScroller');
  private readonly MAX_RECORDING_SECONDS = 120;
  private readonly MAX_VOICE_FILE_BYTES = 10 * 1024 * 1024;

  private scrollTimer: ReturnType<typeof setTimeout> | null = null;
  private lastUserId: string | null = null;
  private mediaRecorder: MediaRecorder | null = null;
  private mediaStream: MediaStream | null = null;
  private audioChunks: Blob[] = [];
  private recordingTimer: ReturnType<typeof setInterval> | null = null;
  private voiceSub: Subscription | null = null;
  private discardRecording = false;
  private activeMimeType = 'audio/webm';
  private isDestroyed = false;

  readonly isAuthenticated = computed(() => Boolean(this.authService.session()?.token));
  readonly currentRole = computed<UserRole>(
    () => this.authService.session()?.role || this.authService.currentUserRole() || 'POSTULANT'
  );
  readonly roleLabelText = computed(() => roleLabel(this.currentRole()));
  readonly isSpeechSynthesisSupported =
    typeof window !== 'undefined' &&
    'speechSynthesis' in window &&
    typeof SpeechSynthesisUtterance !== 'undefined';

  readonly isOpen = signal(false);
  readonly isSending = signal(false);
  readonly errorMessage = signal<string | null>(null);
  readonly messages = signal<AgentUiMessage[]>([]);
  readonly isRecording = signal(false);
  readonly recordingSeconds = signal(0);
  readonly voiceError = signal<string | null>(null);
  readonly isProcessingVoice = signal(false);
  readonly speakingMessageId = signal<string | null>(null);
  readonly formattedRecordingTime = computed(() => {
    const total = this.recordingSeconds();
    const mins = Math.floor(total / 60);
    const secs = total % 60;
    return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  });
  draft = '';

  readonly quickSuggestions = computed<string[]>(() => {
    switch (this.currentRole()) {
      case 'RECRUITER':
        return [
          'Resume el estado de mis vacantes activas',
          '¿Cómo atraer más postulantes verificados?',
          '¿Qué convenios universitarios tengo registrados?'
        ];
      case 'INSTITUTION':
        return [
          'Resume la tasa de empleabilidad actual',
          '¿Cuántos alumnos o habilidades tengo por validar?',
          'Sugiere acciones para impulsar convenios'
        ];
      default:
        return [
          '¿Qué vacantes activas coinciden con mis habilidades?',
          'Revisa el estado de mis postulaciones',
          '¿Qué habilidad me conviene reforzar primero?'
        ];
    }
  });

  constructor() {
    this.destroyRef.onDestroy(() => {
      this.isDestroyed = true;
      if (this.scrollTimer) {
        clearTimeout(this.scrollTimer);
      }
      this.voiceSub?.unsubscribe();
      this.voiceSub = null;
      this.cancelRecording();
      this.stopSpeaking();
    });

    effect(() => {
      const trigger = this.agentService.openChatRequested();
      untracked(() => {
        if (trigger > 0 && this.isAuthenticated()) {
          this.isOpen.set(true);
          this.scrollToBottom();
        }
      });
    });

    effect(() => {
      const userId = this.authService.session()?.userId ?? null;
      untracked(() => {
        if (this.lastUserId !== userId) {
          this.lastUserId = userId;
          this.isOpen.set(false);
          this.messages.set([]);
          this.draft = '';
          this.errorMessage.set(null);
          this.voiceError.set(null);
          this.isSending.set(false);
          this.isProcessingVoice.set(false);
          this.voiceSub?.unsubscribe();
          this.voiceSub = null;
          this.cancelRecording();
          this.stopSpeaking();
        }
      });
    });
  }

  toggleOpen(): void {
    const next = !this.isOpen();
    this.isOpen.set(next);
    if (next) {
      this.scrollToBottom();
    } else {
      this.cancelRecording();
      this.stopSpeaking();
    }
  }

  clearHistory(): void {
    this.stopSpeaking();
    this.messages.set([]);
    this.errorMessage.set(null);
    this.voiceError.set(null);
  }

  onComposerKeydown(event: KeyboardEvent): void {
    if (event.key === 'Enter' && !event.shiftKey) {
      event.preventDefault();
      this.sendPrompt();
    }
  }

  sendPrompt(preset?: string): void {
    const text = (preset ?? this.draft).trim();
    if (!text || this.isSending() || this.isRecording()) {
      return;
    }

    const userMsg: AgentUiMessage = {
      id: `user-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      sender: 'user',
      content: text.slice(0, 2000),
      createdAt: new Date()
    };

    this.messages.update((list) => [...list, userMsg]);
    if (!preset) {
      this.draft = '';
    }
    this.errorMessage.set(null);
    this.voiceError.set(null);
    this.isSending.set(true);
    this.scrollToBottom();

    this.agentService.chat(userMsg.content).subscribe({
      next: (res) => {
        const assistantMsg: AgentUiMessage = {
          id: `assistant-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
          sender: 'assistant',
          content: res.reply?.trim() || 'Listo. ¿En qué más te puedo ayudar?',
          createdAt: new Date()
        };
        this.messages.update((list) => [...list, assistantMsg]);
        this.isSending.set(false);
        this.scrollToBottom();
      },
      error: (err) => {
        const msg = readApiError(err, 'No se pudo conectar con el asistente IA de UNEXT.');
        this.errorMessage.set(msg);
        this.isSending.set(false);
        this.scrollToBottom();
      }
    });
  }

  async startRecording(): Promise<void> {
    if (this.isRecording() || this.isSending()) {
      return;
    }

    this.stopSpeaking();
    this.voiceError.set(null);
    this.errorMessage.set(null);

    if (
      typeof navigator === 'undefined' ||
      !navigator.mediaDevices?.getUserMedia ||
      typeof MediaRecorder === 'undefined'
    ) {
      this.voiceError.set('Tu navegador no soporta grabación de audio desde el micrófono.');
      return;
    }

    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    } catch (err) {
      this.voiceError.set(this.resolveMicrophoneError(err));
      return;
    }

    if (this.isDestroyed || !this.isOpen()) {
      stream.getTracks().forEach((t) => t.stop());
      return;
    }

    const preferredMimeType =
      typeof MediaRecorder.isTypeSupported === 'function'
        ? MediaRecorder.isTypeSupported('audio/webm')
          ? 'audio/webm'
          : 'audio/mp4'
        : 'audio/webm';

    let recorder: MediaRecorder;
    try {
      const canUsePreferred =
        typeof MediaRecorder.isTypeSupported === 'function' &&
        MediaRecorder.isTypeSupported(preferredMimeType);
      recorder = canUsePreferred
        ? new MediaRecorder(stream, { mimeType: preferredMimeType })
        : new MediaRecorder(stream);
    } catch {
      try {
        recorder = new MediaRecorder(stream);
      } catch {
        stream.getTracks().forEach((t) => t.stop());
        this.voiceError.set('No se pudo iniciar la grabación de audio en este dispositivo.');
        return;
      }
    }

    this.mediaStream = stream;
    this.mediaRecorder = recorder;
    this.audioChunks = [];
    this.discardRecording = false;
    this.activeMimeType = recorder.mimeType || preferredMimeType;

    recorder.ondataavailable = (event: BlobEvent) => {
      if (event.data && event.data.size > 0) {
        this.audioChunks.push(event.data);
      }
    };

    recorder.onerror = () => {
      this.ngZone.run(() => {
        this.releaseMediaResources();
        this.isRecording.set(false);
        this.recordingSeconds.set(0);
        if (!this.isDestroyed) {
          this.voiceError.set('Ocurrió un error durante la grabación de voz.');
        }
      });
    };

    recorder.onstop = () => {
      this.ngZone.run(() => {
        const shouldDiscard = this.discardRecording;
        const chunks = [...this.audioChunks];
        const finalMimeType = recorder.mimeType || this.activeMimeType || preferredMimeType;

        this.releaseMediaResources();
        this.isRecording.set(false);
        this.recordingSeconds.set(0);

        if (shouldDiscard || this.isDestroyed) {
          return;
        }

        const audioBlob = new Blob(chunks, { type: finalMimeType });
        if (audioBlob.size === 0) {
          this.voiceError.set('No se grabó audio. Intenta hablar más cerca del micrófono.');
          return;
        }
        if (audioBlob.size > this.MAX_VOICE_FILE_BYTES) {
          this.voiceError.set('El archivo de audio supera el tamaño máximo permitido de 10 MB.');
          return;
        }

        this.sendRecordedAudio(audioBlob, this.resolveAudioFilename(finalMimeType));
      });
    };

    try {
      recorder.start();
    } catch {
      this.releaseMediaResources();
      this.voiceError.set('No se pudo comenzar la grabación de voz.');
      return;
    }

    this.recordingSeconds.set(0);
    this.isRecording.set(true);
    this.recordingTimer = setInterval(() => {
      const nextSeconds = this.recordingSeconds() + 1;
      this.recordingSeconds.set(nextSeconds);
      if (nextSeconds >= this.MAX_RECORDING_SECONDS) {
        this.stopAndSendRecording();
      }
    }, 1000);
  }

  stopAndSendRecording(): void {
    if (!this.isRecording()) {
      return;
    }

    this.discardRecording = false;
    if (this.recordingTimer) {
      clearInterval(this.recordingTimer);
      this.recordingTimer = null;
    }

    if (this.mediaRecorder && this.mediaRecorder.state !== 'inactive') {
      try {
        this.mediaRecorder.stop();
        return;
      } catch {
        // Si falló stop(), liberamos recursos de inmediato
      }
    }

    this.releaseMediaResources();
    this.isRecording.set(false);
    this.recordingSeconds.set(0);
  }

  cancelRecording(): void {
    this.discardRecording = true;
    if (this.recordingTimer) {
      clearInterval(this.recordingTimer);
      this.recordingTimer = null;
    }

    if (this.mediaRecorder) {
      this.mediaRecorder.ondataavailable = null;
      this.mediaRecorder.onstop = null;
      this.mediaRecorder.onerror = null;
      if (this.mediaRecorder.state !== 'inactive') {
        try {
          this.mediaRecorder.stop();
        } catch {
          // Ignorar errores al abortar grabadora ya detenida
        }
      }
    }

    this.releaseMediaResources();
    this.isRecording.set(false);
    this.recordingSeconds.set(0);
  }

  dismissVoiceError(): void {
    this.voiceError.set(null);
  }

  toggleSpeak(msg: AgentUiMessage): void {
    if (!this.isSpeechSynthesisSupported || msg.sender !== 'assistant') {
      return;
    }

    if (this.speakingMessageId() === msg.id) {
      this.stopSpeaking();
      return;
    }

    this.stopSpeaking();

    const cleanedText = this.stripMarkdownForSpeech(msg.content);
    if (!cleanedText) {
      return;
    }

    const utterance = new SpeechSynthesisUtterance(cleanedText);
    const voices = window.speechSynthesis.getVoices();
    const preferredVoice =
      voices.find((v) => v.lang.toLowerCase() === 'es-pe') ??
      voices.find((v) => v.lang.toLowerCase() === 'es-es') ??
      voices.find((v) => v.lang.toLowerCase().startsWith('es'));

    if (preferredVoice) {
      utterance.voice = preferredVoice;
      utterance.lang = preferredVoice.lang;
    } else {
      utterance.lang = 'es-PE';
    }

    this.speakingMessageId.set(msg.id);
    utterance.onend = () => {
      this.ngZone.run(() => {
        if (!this.isDestroyed && this.speakingMessageId() === msg.id) {
          this.speakingMessageId.set(null);
        }
      });
    };
    utterance.onerror = () => {
      this.ngZone.run(() => {
        if (!this.isDestroyed && this.speakingMessageId() === msg.id) {
          this.speakingMessageId.set(null);
        }
      });
    };

    window.speechSynthesis.speak(utterance);
  }

  stopSpeaking(): void {
    if (this.isSpeechSynthesisSupported) {
      window.speechSynthesis.cancel();
    }
    this.speakingMessageId.set(null);
  }

  private sendRecordedAudio(audioBlob: Blob, filename: string): void {
    this.voiceSub?.unsubscribe();
    this.voiceError.set(null);
    this.errorMessage.set(null);
    this.isSending.set(true);
    this.isProcessingVoice.set(true);
    this.scrollToBottom();

    this.voiceSub = this.agentService.sendVoiceMessage(audioBlob, filename).subscribe({
      next: (res) => {
        const userMsg: AgentUiMessage = {
          id: `user-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
          sender: 'user',
          content: res.transcript?.trim() || 'Mensaje de voz',
          createdAt: new Date(),
          isVoice: true
        };
        const assistantMsg: AgentUiMessage = {
          id: `assistant-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
          sender: 'assistant',
          content: res.reply?.trim() || 'Listo. ¿En qué más te puedo ayudar?',
          createdAt: new Date()
        };
        this.messages.update((list) => [...list, userMsg, assistantMsg]);
        this.isSending.set(false);
        this.isProcessingVoice.set(false);
        this.voiceSub = null;
        this.scrollToBottom();
      },
      error: (err) => {
        this.voiceError.set(
          readApiError(err, 'No se pudo procesar el mensaje de voz con el asistente IA.')
        );
        this.isSending.set(false);
        this.isProcessingVoice.set(false);
        this.voiceSub = null;
        this.scrollToBottom();
      }
    });
  }

  private resolveAudioFilename(mimeType: string): string {
    const normalized = mimeType.toLowerCase();
    if (normalized.includes('mp4') || normalized.includes('m4a')) {
      return 'audio.mp4';
    }
    if (normalized.includes('ogg')) {
      return 'audio.ogg';
    }
    if (normalized.includes('wav')) {
      return 'audio.wav';
    }
    return 'audio.webm';
  }

  private releaseMediaResources(): void {
    if (this.recordingTimer) {
      clearInterval(this.recordingTimer);
      this.recordingTimer = null;
    }
    if (this.mediaStream) {
      this.mediaStream.getTracks().forEach((t) => t.stop());
      this.mediaStream = null;
    }
    this.mediaRecorder = null;
    this.audioChunks = [];
  }

  private resolveMicrophoneError(err: unknown): string {
    const name = err instanceof DOMException ? err.name : '';
    if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
      return 'Permiso de micrófono denegado. Habilita el acceso al micrófono en tu navegador.';
    }
    if (name === 'NotFoundError' || name === 'DevicesNotFoundError') {
      return 'No se encontró ningún micrófono disponible en tu dispositivo.';
    }
    if (name === 'NotReadableError' || name === 'TrackStartError') {
      return 'El micrófono está ocupado por otra aplicación. Ciérrala e intenta nuevamente.';
    }
    if (name === 'SecurityError') {
      return 'La grabación por voz requiere un contexto seguro (HTTPS o localhost).';
    }
    return 'No se pudo acceder al micrófono. Verifica los permisos de tu navegador.';
  }

  private stripMarkdownForSpeech(content: string): string {
    return content
      .replace(/```[\s\S]*?```/g, ' ')
      .replace(/`([^`]+)`/g, '$1')
      .replace(/\*\*([^*]+)\*\*/g, '$1')
      .replace(/(^|[^*])\*(\S(?:[^*\n]*?\S)?)\*(?!\*)/g, '$1$2')
      .replace(/__([^_]+)__/g, '$1')
      .replace(/^#{1,6}\s+/gm, '')
      .replace(/\s+/g, ' ')
      .trim();
  }

  private scrollToBottom(): void {
    if (this.scrollTimer) {
      clearTimeout(this.scrollTimer);
    }
    this.scrollTimer = setTimeout(() => {
      const el = this.scroller()?.nativeElement;
      if (el) {
        el.scrollTop = el.scrollHeight;
      }
      this.scrollTimer = null;
    }, 30);
  }
}
