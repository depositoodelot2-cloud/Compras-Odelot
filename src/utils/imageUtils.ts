/**
 * Utilities for image resizing, compression and camera capture
 */

export const MAX_IMAGE_DIMENSION = 800;
export const DEFAULT_IMAGE_QUALITY = 0.7;
export const MAX_STORAGE_UPLOAD_BYTES = 2 * 1024 * 1024; // 2 MB

export interface CompressedImageResult {
  blob: Blob;
  contentType: string;
  ext: 'webp' | 'jpg';
  previewUrl: string;
  width: number;
  height: number;
}

function canvasToBlobWithFallback(
  canvas: HTMLCanvasElement,
  quality: number
): Promise<{ blob: Blob; contentType: string; ext: 'webp' | 'jpg' }> {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (webpBlob) => {
        if (webpBlob && webpBlob.type === 'image/webp') {
          resolve({ blob: webpBlob, contentType: 'image/webp', ext: 'webp' });
          return;
        }
        canvas.toBlob(
          (jpegBlob) => {
            if (jpegBlob) {
              resolve({ blob: jpegBlob, contentType: 'image/jpeg', ext: 'jpg' });
            } else {
              reject(new Error('Falha ao comprimir a imagem no navegador.'));
            }
          },
          'image/jpeg',
          quality
        );
      },
      'image/webp',
      quality
    );
  });
}

export async function compressImageToBlob(
  source: File | Blob | string,
  maxWidth = MAX_IMAGE_DIMENSION,
  maxHeight = MAX_IMAGE_DIMENSION,
  quality = DEFAULT_IMAGE_QUALITY
): Promise<CompressedImageResult> {
  const objectUrlToRevoke = typeof source !== 'string' ? URL.createObjectURL(source) : null;

  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const imageEl = new Image();
      if (typeof source === 'string' && !source.startsWith('data:') && !source.startsWith('blob:')) {
        imageEl.crossOrigin = 'anonymous';
      }
      imageEl.onload = () => resolve(imageEl);
      imageEl.onerror = () => reject(new Error('Não foi possível carregar a imagem selecionada.'));
      imageEl.src = objectUrlToRevoke || (source as string);
    });

    let width = img.naturalWidth || img.width || 800;
    let height = img.naturalHeight || img.height || 800;

    // Resize proportionally keeping longest side <= maxWidth / maxHeight (default 800px)
    if (width >= height) {
      if (width > maxWidth) {
        height = Math.max(1, Math.round((height * maxWidth) / width));
        width = maxWidth;
      }
    } else {
      if (height > maxHeight) {
        width = Math.max(1, Math.round((width * maxHeight) / height));
        height = maxHeight;
      }
    }

    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;

    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error('Contexto gráfico indisponível para redimensionar a imagem.');
    }

    ctx.drawImage(img, 0, 0, width, height);

    let encoded = await canvasToBlobWithFallback(canvas, quality);

    // Ensure final compressed image never exceeds 2 MB limit
    if (encoded.blob.size > MAX_STORAGE_UPLOAD_BYTES) {
      for (const retryQuality of [0.55, 0.4, 0.25]) {
        encoded = await canvasToBlobWithFallback(canvas, retryQuality);
        if (encoded.blob.size <= MAX_STORAGE_UPLOAD_BYTES) break;
      }
    }

    if (encoded.blob.size > MAX_STORAGE_UPLOAD_BYTES) {
      throw new Error('A imagem continua acima do limite de 2 MB após a compressão.');
    }

    const previewUrl = URL.createObjectURL(encoded.blob);
    return {
      blob: encoded.blob,
      contentType: encoded.contentType,
      ext: encoded.ext,
      previewUrl,
      width,
      height,
    };
  } finally {
    if (objectUrlToRevoke) {
      try {
        URL.revokeObjectURL(objectUrlToRevoke);
      } catch {}
    }
  }
}

export async function compressImage(
  source: File | Blob | string,
  maxWidth = MAX_IMAGE_DIMENSION,
  maxHeight = MAX_IMAGE_DIMENSION,
  quality = DEFAULT_IMAGE_QUALITY
): Promise<string> {
  const result = await compressImageToBlob(source, maxWidth, maxHeight, quality);
  return result.previewUrl;
}

function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => {
      if (typeof reader.result === 'string' && reader.result.startsWith('data:')) {
        resolve(reader.result);
      } else {
        reject(new Error('Falha ao converter a imagem para data URL.'));
      }
    };
    reader.onerror = () => reject(new Error('Erro ao ler os dados da imagem.'));
    reader.readAsDataURL(blob);
  });
}

export async function blobToCompactDataUrl(
  blob: Blob,
  maxDimension = 500,
  initialQuality = 0.65,
  maxDataUrlLength = 120 * 1024
): Promise<string> {
  const objectUrl = URL.createObjectURL(blob);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const imageEl = new Image();
      imageEl.onload = () => resolve(imageEl);
      imageEl.onerror = () => reject(new Error('Não foi possível processar a imagem para salvamento.'));
      imageEl.src = objectUrl;
    });

    const attempts = [
      { dim: maxDimension, quality: initialQuality },
      { dim: Math.min(maxDimension, 420), quality: 0.5 },
      { dim: Math.min(maxDimension, 360), quality: 0.38 },
      { dim: Math.min(maxDimension, 300), quality: 0.28 },
    ];

    let lastDataUrl = '';
    for (const attempt of attempts) {
      let width = img.naturalWidth || img.width || attempt.dim;
      let height = img.naturalHeight || img.height || attempt.dim;

      if (width >= height) {
        if (width > attempt.dim) {
          height = Math.max(1, Math.round((height * attempt.dim) / width));
          width = attempt.dim;
        }
      } else {
        if (height > attempt.dim) {
          width = Math.max(1, Math.round((width * attempt.dim) / height));
          height = attempt.dim;
        }
      }

      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        throw new Error('Contexto gráfico indisponível para comprimir a imagem.');
      }
      ctx.drawImage(img, 0, 0, width, height);

      const encoded = await canvasToBlobWithFallback(canvas, attempt.quality);
      lastDataUrl = await blobToDataUrl(encoded.blob);
      if (lastDataUrl.length <= maxDataUrlLength) {
        return lastDataUrl;
      }
    }

    return lastDataUrl;
  } finally {
    try {
      URL.revokeObjectURL(objectUrl);
    } catch {}
  }
}
