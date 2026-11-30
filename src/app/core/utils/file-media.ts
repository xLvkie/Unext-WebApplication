export type DetectedFileSignature =
  | 'pdf'
  | 'png'
  | 'jpeg'
  | 'gif'
  | 'webp'
  | 'mp4'
  | 'webm'
  | 'doc'
  | 'docx'
  | 'unknown';

export interface ProcessedFeedMedia {
  dataUrl: string;
  mediaType: 'image' | 'gif' | 'video';
  mimeType: string;
  originalSizeBytes: number;
  optimizedSizeBytes: number;
  originalSizeLabel: string;
  optimizedSizeLabel: string;
  wasCompressed: boolean;
}

export interface MediaProcessingProgress {
  stage: 'optimizing-image' | 'reading-gif' | 'compressing-video' | 'reading-video';
  message: string;
  percent?: number;
}

const FEED_IMAGE_MAX_SIDE = 1280;
const FEED_IMAGE_SOURCE_MAX_BYTES = 15 * 1024 * 1024;
const FEED_IMAGE_OUTPUT_MAX_BYTES = 5 * 1024 * 1024;
const FEED_GIF_MAX_BYTES = 4 * 1024 * 1024;
const FEED_VIDEO_COMPRESS_THRESHOLD_BYTES = 4 * 1024 * 1024;
const FEED_VIDEO_SOURCE_MAX_BYTES = 25 * 1024 * 1024;
const FEED_VIDEO_OUTPUT_MAX_BYTES = 8 * 1024 * 1024;
const FEED_VIDEO_MAX_DURATION_SECONDS = 60;

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) {
    return '0 KB';
  }
  if (bytes >= 1024 * 1024) {
    return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  }
  return `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

export function estimateDataUrlBytes(dataUrl: string): number {
  if (!dataUrl || !dataUrl.startsWith('data:')) {
    return 0;
  }
  const commaIdx = dataUrl.indexOf(',');
  if (commaIdx < 0) {
    return 0;
  }
  const base64 = dataUrl.slice(commaIdx + 1).replace(/\s+/g, '');
  if (!base64) {
    return 0;
  }
  const padding = base64.endsWith('==') ? 2 : base64.endsWith('=') ? 1 : 0;
  return Math.max(0, Math.floor((base64.length * 3) / 4) - padding);
}

function encodeCanvasToWebp(
  canvas: HTMLCanvasElement,
  quality = 0.8
): { dataUrl: string; mimeType: 'image/webp' | 'image/jpeg' } {
  const webpDataUrl = canvas.toDataURL('image/webp', quality);
  if (webpDataUrl.startsWith('data:image/webp')) {
    return { dataUrl: webpDataUrl, mimeType: 'image/webp' };
  }

  const fallbackCanvas = document.createElement('canvas');
  fallbackCanvas.width = canvas.width;
  fallbackCanvas.height = canvas.height;
  const fallbackCtx = fallbackCanvas.getContext('2d');
  if (fallbackCtx) {
    fallbackCtx.fillStyle = '#FFFFFF';
    fallbackCtx.fillRect(0, 0, fallbackCanvas.width, fallbackCanvas.height);
    fallbackCtx.drawImage(canvas, 0, 0);
    return {
      dataUrl: fallbackCanvas.toDataURL('image/jpeg', quality),
      mimeType: 'image/jpeg'
    };
  }

  return {
    dataUrl: canvas.toDataURL('image/jpeg', quality),
    mimeType: 'image/jpeg'
  };
}

function blobToDataUrl(blob: Blob, errorMessage = 'Error al leer el archivo'): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error(errorMessage));
    reader.onload = () => resolve(reader.result as string);
    reader.readAsDataURL(blob);
  });
}

function loadImageFromDataUrl(dataUrl: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onerror = () => reject(new Error('Formato de imagen inválido'));
    img.onload = () => resolve(img);
    img.src = dataUrl;
  });
}

function matchBytes(bytes: Uint8Array, signature: number[], offset = 0): boolean {
  if (bytes.length < offset + signature.length) {
    return false;
  }
  return signature.every((byte, idx) => bytes[offset + idx] === byte);
}

// Inspecciona los magic bytes reales del archivo sin confiar solo en la extensión o MIME
export async function detectFileSignature(file: Blob): Promise<DetectedFileSignature> {
  const buffer = await file.slice(0, 32).arrayBuffer();
  const bytes = new Uint8Array(buffer);

  // %PDF
  if (matchBytes(bytes, [0x25, 0x50, 0x44, 0x46])) {
    return 'pdf';
  }
  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (matchBytes(bytes, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) {
    return 'png';
  }
  // JPEG: FF D8 FF
  if (matchBytes(bytes, [0xff, 0xd8, 0xff])) {
    return 'jpeg';
  }
  // GIF: GIF87a / GIF89a
  if (
    matchBytes(bytes, [0x47, 0x49, 0x46, 0x38]) &&
    bytes.length >= 6 &&
    (bytes[4] === 0x37 || bytes[4] === 0x39) &&
    bytes[5] === 0x61
  ) {
    return 'gif';
  }
  // WEBP: RIFF....WEBP
  if (matchBytes(bytes, [0x52, 0x49, 0x46, 0x46]) && matchBytes(bytes, [0x57, 0x45, 0x42, 0x50], 8)) {
    return 'webp';
  }
  // MP4: ....ftyp
  if (bytes.length >= 8 && matchBytes(bytes, [0x66, 0x74, 0x79, 0x70], 4)) {
    return 'mp4';
  }
  // WebM / EBML: 1A 45 DF A3
  if (matchBytes(bytes, [0x1a, 0x45, 0xdf, 0xa3])) {
    return 'webm';
  }
  // DOC binario (OLE2): D0 CF 11 E0 A1 B1 1A E1
  if (matchBytes(bytes, [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1])) {
    return 'doc';
  }
  // DOCX (OOXML ZIP): 50 4B 03 04 (o variantes de archivo ZIP vacío/spanned)
  if (
    matchBytes(bytes, [0x50, 0x4b, 0x03, 0x04]) ||
    matchBytes(bytes, [0x50, 0x4b, 0x05, 0x06]) ||
    matchBytes(bytes, [0x50, 0x4b, 0x07, 0x08])
  ) {
    return 'docx';
  }

  return 'unknown';
}

export async function assertFileMagicBytes(
  file: File,
  allowed: readonly DetectedFileSignature[],
  customErrorMessage?: string
): Promise<DetectedFileSignature> {
  const detected = await detectFileSignature(file);
  const lowerName = (file.name || '').toLowerCase();

  const matchesDocxMeta =
    detected !== 'docx' ||
    lowerName.endsWith('.docx') ||
    file.type === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
  const matchesDocMeta =
    detected !== 'doc' || lowerName.endsWith('.doc') || file.type === 'application/msword';

  if (!allowed.includes(detected) || !matchesDocxMeta || !matchesDocMeta) {
    throw new Error(
      customErrorMessage ||
        `El archivo "${file.name}" no corresponde a un formato binario válido (${allowed
          .map((s) => s.toUpperCase())
          .join(', ')}).`
    );
  }

  return detected;
}

export async function resizeImageFile(
  file: File,
  targetW: number,
  targetH: number,
  quality = 0.8
): Promise<string> {
  await assertFileMagicBytes(
    file,
    ['png', 'jpeg', 'webp', 'gif'],
    `La imagen "${file.name}" no tiene una firma binaria válida (PNG, JPG, WEBP o GIF).`
  );

  const sourceDataUrl = await blobToDataUrl(file, 'No se pudo leer la imagen');
  const img = await loadImageFromDataUrl(sourceDataUrl);

  const canvas = document.createElement('canvas');
  canvas.width = targetW;
  canvas.height = targetH;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('No se pudo inicializar el procesador de imagen');
  }

  const scale = Math.max(targetW / img.width, targetH / img.height);
  const scaledW = img.width * scale;
  const scaledH = img.height * scale;
  ctx.drawImage(img, (targetW - scaledW) / 2, (targetH - scaledH) / 2, scaledW, scaledH);

  return encodeCanvasToWebp(canvas, quality).dataUrl;
}

// Convierte un archivo a DataURL validando opcionalmente sus magic bytes reales
export async function readFileAsDataUrl(
  file: File,
  allowedSignatures?: readonly DetectedFileSignature[]
): Promise<{ dataUrl: string; fileName: string; fileSizeLabel: string }> {
  if (allowedSignatures && allowedSignatures.length > 0) {
    await assertFileMagicBytes(file, allowedSignatures);
  }

  const dataUrl = await blobToDataUrl(file, 'Error al leer el archivo');
  return {
    dataUrl,
    fileName: file.name,
    fileSizeLabel: formatBytes(file.size)
  };
}

// Procesa Imágenes (.webp), GIFs animados (sin pérdida de animación) y Videos cortos con detalle
export async function processFeedMediaFileDetailed(
  file: File,
  onProgress?: (progress: MediaProcessingProgress) => void
): Promise<ProcessedFeedMedia> {
  const lowerName = (file.name || '').toLowerCase();
  const isGif = file.type === 'image/gif' || lowerName.endsWith('.gif');
  const isVideo =
    file.type.startsWith('video/') || /\.(mp4|webm)$/i.test(lowerName);
  const isImage = !isGif && (file.type.startsWith('image/') || /\.(png|jpe?g|webp)$/i.test(lowerName));

  if (!isImage && !isGif && !isVideo) {
    throw new Error(
      'Formato no soportado. Sube imágenes (PNG, JPG, WEBP), GIFs animados o videos (MP4, WEBM).'
    );
  }

  const detected = await detectFileSignature(file);

  if (isGif) {
    if (detected !== 'gif') {
      throw new Error(`El archivo "${file.name}" no tiene una firma binaria GIF válida.`);
    }
    if (file.size > FEED_GIF_MAX_BYTES) {
      throw new Error(
        `El GIF "${file.name}" pesa ${formatBytes(file.size)} y supera el máximo permitido de 4 MB.`
      );
    }
    onProgress?.({ stage: 'reading-gif', message: 'Cargando GIF animado...' });
    const dataUrl = await blobToDataUrl(file, 'Error al procesar el GIF animado');
    return {
      dataUrl,
      mediaType: 'gif',
      mimeType: 'image/gif',
      originalSizeBytes: file.size,
      optimizedSizeBytes: file.size,
      originalSizeLabel: formatBytes(file.size),
      optimizedSizeLabel: formatBytes(file.size),
      wasCompressed: false
    };
  }

  if (isImage) {
    if (detected !== 'png' && detected !== 'jpeg' && detected !== 'webp') {
      throw new Error(
        `La imagen "${file.name}" no corresponde a un archivo PNG, JPG o WEBP válido.`
      );
    }
    if (file.size > FEED_IMAGE_SOURCE_MAX_BYTES) {
      throw new Error(`La imagen "${file.name}" supera el tamaño máximo de entrada de 15 MB.`);
    }
    onProgress?.({ stage: 'optimizing-image', message: 'Optimizando imagen a WebP...' });
    return optimizeStaticImageToWebp(file);
  }

  if (detected !== 'mp4' && detected !== 'webm') {
    throw new Error(
      `El video "${file.name}" no tiene un encabezado binario válido de MP4 o WebM.`
    );
  }

  return processFeedVideoFile(file, onProgress);
}

// Retrocompatible: retorna solo el DataURL final optimizado
export async function processFeedMediaFile(
  file: File,
  onProgress?: (progress: MediaProcessingProgress) => void
): Promise<string> {
  const result = await processFeedMediaFileDetailed(file, onProgress);
  return result.dataUrl;
}

async function optimizeStaticImageToWebp(file: File): Promise<ProcessedFeedMedia> {
  const sourceDataUrl = await blobToDataUrl(file, 'Error al leer la imagen');
  const img = await loadImageFromDataUrl(sourceDataUrl);

  const scale = Math.min(1, FEED_IMAGE_MAX_SIDE / img.width, FEED_IMAGE_MAX_SIDE / img.height);
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(img.width * scale));
  canvas.height = Math.max(1, Math.round(img.height * scale));
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('No se pudo inicializar el optimizador de imagen');
  }
  ctx.drawImage(img, 0, 0, canvas.width, canvas.height);

  let encoded = encodeCanvasToWebp(canvas, 0.8);
  let outputBytes = estimateDataUrlBytes(encoded.dataUrl);

  if (outputBytes > FEED_IMAGE_OUTPUT_MAX_BYTES) {
    encoded = encodeCanvasToWebp(canvas, 0.68);
    outputBytes = estimateDataUrlBytes(encoded.dataUrl);
  }

  if (outputBytes > FEED_IMAGE_OUTPUT_MAX_BYTES) {
    throw new Error(
      `La imagen "${file.name}" sigue superando los 5 MB tras la optimización.`
    );
  }

  return {
    dataUrl: encoded.dataUrl,
    mediaType: 'image',
    mimeType: encoded.mimeType,
    originalSizeBytes: file.size,
    optimizedSizeBytes: outputBytes,
    originalSizeLabel: formatBytes(file.size),
    optimizedSizeLabel: formatBytes(outputBytes),
    wasCompressed: outputBytes < file.size || file.type !== encoded.mimeType
  };
}

async function processFeedVideoFile(
  file: File,
  onProgress?: (progress: MediaProcessingProgress) => void
): Promise<ProcessedFeedMedia> {
  if (file.size > FEED_VIDEO_SOURCE_MAX_BYTES) {
    throw new Error(
      `El video "${file.name}" supera el máximo de entrada de 25 MB. Recórtalo antes de subirlo.`
    );
  }

  const metadata = await readVideoMetadata(file);
  if (Number.isFinite(metadata.duration) && metadata.duration > FEED_VIDEO_MAX_DURATION_SECONDS) {
    throw new Error(
      `El video dura ${Math.round(metadata.duration)}s y supera el máximo permitido de ${FEED_VIDEO_MAX_DURATION_SECONDS}s.`
    );
  }

  if (file.size <= FEED_VIDEO_COMPRESS_THRESHOLD_BYTES) {
    onProgress?.({ stage: 'reading-video', message: 'Cargando video...' });
    const dataUrl = await blobToDataUrl(file, 'Error al leer el video');
    return {
      dataUrl,
      mediaType: 'video',
      mimeType: file.type || 'video/mp4',
      originalSizeBytes: file.size,
      optimizedSizeBytes: file.size,
      originalSizeLabel: formatBytes(file.size),
      optimizedSizeLabel: formatBytes(file.size),
      wasCompressed: false
    };
  }

  onProgress?.({
    stage: 'compressing-video',
    message: 'Optimizando resolución y peso del video...',
    percent: 0
  });

  const compressedBlob = await tryCompressVideoToWebm(file, metadata, onProgress);
  if (compressedBlob && compressedBlob.size > 0 && compressedBlob.size < file.size && compressedBlob.size <= FEED_VIDEO_OUTPUT_MAX_BYTES) {
    const dataUrl = await blobToDataUrl(compressedBlob, 'Error al codificar el video optimizado');
    return {
      dataUrl,
      mediaType: 'video',
      mimeType: 'video/webm',
      originalSizeBytes: file.size,
      optimizedSizeBytes: compressedBlob.size,
      originalSizeLabel: formatBytes(file.size),
      optimizedSizeLabel: formatBytes(compressedBlob.size),
      wasCompressed: true
    };
  }

  if (file.size <= FEED_VIDEO_OUTPUT_MAX_BYTES) {
    onProgress?.({ stage: 'reading-video', message: 'Cargando video original...' });
    const dataUrl = await blobToDataUrl(file, 'Error al leer el video');
    return {
      dataUrl,
      mediaType: 'video',
      mimeType: file.type || 'video/mp4',
      originalSizeBytes: file.size,
      optimizedSizeBytes: file.size,
      originalSizeLabel: formatBytes(file.size),
      optimizedSizeLabel: formatBytes(file.size),
      wasCompressed: false
    };
  }

  throw new Error(
    `El video "${file.name}" (${formatBytes(file.size)}) supera el límite de 8 MB y no pudo comprimirse lo suficiente.`
  );
}

function readVideoMetadata(file: File): Promise<{ duration: number; width: number; height: number }> {
  return new Promise((resolve, reject) => {
    const objectUrl = URL.createObjectURL(file);
    const video = document.createElement('video');
    video.preload = 'metadata';
    video.muted = true;

    const cleanup = () => {
      video.onloadedmetadata = null;
      video.onerror = null;
      video.removeAttribute('src');
      video.load();
      URL.revokeObjectURL(objectUrl);
    };

    video.onloadedmetadata = () => {
      const result = {
        duration: Number.isFinite(video.duration) ? video.duration : 0,
        width: video.videoWidth || 1280,
        height: video.videoHeight || 720
      };
      cleanup();
      resolve(result);
    };

    video.onerror = () => {
      cleanup();
      reject(new Error(`No se pudieron leer los metadatos del video "${file.name}".`));
    };

    video.src = objectUrl;
  });
}

async function tryCompressVideoToWebm(
  file: File,
  metadata: { duration: number; width: number; height: number },
  onProgress?: (progress: MediaProcessingProgress) => void
): Promise<Blob | null> {
  if (
    typeof MediaRecorder === 'undefined' ||
    typeof HTMLCanvasElement === 'undefined' ||
    typeof HTMLCanvasElement.prototype.captureStream !== 'function'
  ) {
    return null;
  }

  const candidateMime = ['video/webm;codecs=vp8', 'video/webm'].find(
    (mime) => typeof MediaRecorder.isTypeSupported === 'function' && MediaRecorder.isTypeSupported(mime)
  );
  if (!candidateMime) {
    return null;
  }

  const objectUrl = URL.createObjectURL(file);
  const video = document.createElement('video');
  video.src = objectUrl;
  video.playsInline = true;
  video.muted = false;
  video.volume = 0;

  let canvasStream: MediaStream | null = null;
  let audioCtx: AudioContext | null = null;
  let rafId = 0;

  try {
    await new Promise<void>((resolve, reject) => {
      video.onloadeddata = () => resolve();
      video.onerror = () => reject(new Error('No se pudo reproducir el video para comprimirlo.'));
    });

    const scale = Math.min(1, 720 / Math.max(1, metadata.width));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(2, Math.round(metadata.width * scale));
    canvas.height = Math.max(2, Math.round(metadata.height * scale));
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      return null;
    }

    canvasStream = canvas.captureStream(24);
    const combinedTracks: MediaStreamTrack[] = [...canvasStream.getVideoTracks()];

    try {
      const AudioContextCtor = window.AudioContext;
      if (AudioContextCtor) {
        audioCtx = new AudioContextCtor();
        const source = audioCtx.createMediaElementSource(video);
        const dest = audioCtx.createMediaStreamDestination();
        source.connect(dest);
        combinedTracks.push(...dest.stream.getAudioTracks());
      }
    } catch {
      // Continuar sin pista de audio si el navegador bloquea AudioContext
    }

    const combinedStream = new MediaStream(combinedTracks);
    const recorder = new MediaRecorder(combinedStream, {
      mimeType: candidateMime,
      videoBitsPerSecond: 900_000
    });

    const chunks: Blob[] = [];
    recorder.ondataavailable = (event: BlobEvent) => {
      if (event.data && event.data.size > 0) {
        chunks.push(event.data);
      }
    };

    const recordedPromise = new Promise<Blob | null>((resolve) => {
      recorder.onstop = () => {
        resolve(chunks.length > 0 ? new Blob(chunks, { type: 'video/webm' }) : null);
      };
      recorder.onerror = () => resolve(null);
    });

    const drawFrame = () => {
      if (video.paused || video.ended) {
        return;
      }
      ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
      if (metadata.duration > 0) {
        const pct = Math.min(99, Math.round((video.currentTime / metadata.duration) * 100));
        onProgress?.({
          stage: 'compressing-video',
          message: `Comprimiendo video (${pct}%)...`,
          percent: pct
        });
      }
      rafId = requestAnimationFrame(drawFrame);
    };

    recorder.start(250);
    await video.play();
    drawFrame();

    await new Promise<void>((resolve) => {
      video.onended = () => resolve();
      video.onerror = () => resolve();
    });

    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
    if (recorder.state !== 'inactive') {
      recorder.stop();
    }

    return await recordedPromise;
  } catch {
    return null;
  } finally {
    if (rafId) {
      cancelAnimationFrame(rafId);
    }
    video.pause();
    video.removeAttribute('src');
    video.load();
    canvasStream?.getTracks().forEach((t) => t.stop());
    if (audioCtx) {
      await audioCtx.close().catch(() => {});
    }
    URL.revokeObjectURL(objectUrl);
  }
}

export function isVideoUrl(url?: string | null): boolean {
  if (!url) return false;
  return url.startsWith('data:video/') || /\.(mp4|webm|ogg)$/i.test(url);
}
