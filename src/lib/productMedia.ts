export function isValidExternalPhotoUrl(url: string): boolean {
  const trimmed = url.trim();
  if (!trimmed || trimmed.length > 500) return false;
  return /^(https?:\/\/|\/assets\/|\/src\/assets\/)/i.test(trimmed);
}

function loadImageElement(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Não foi possível ler o arquivo de imagem.'));
    img.src = src;
  });
}

export async function compressProductImage(file: File): Promise<string> {
  if (!file.type.startsWith('image/')) {
    throw new Error('Selecione um arquivo de imagem válido (JPG, PNG ou WebP).');
  }
  if (file.size > 12 * 1024 * 1024) {
    throw new Error('Imagem muito grande. Escolha um arquivo de até 12 MB.');
  }

  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await loadImageElement(objectUrl);
    const maxW = 420;
    const maxH = 320;
    const ratio = Math.min(maxW / Math.max(1, img.width), maxH / Math.max(1, img.height), 1);
    const width = Math.max(1, Math.round(img.width * ratio));
    const height = Math.max(1, Math.round(img.height * ratio));

    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error('Não foi possível processar a miniatura da foto.');
    }
    ctx.drawImage(img, 0, 0, width, height);

    const attempts: Array<{ mime: 'image/webp' | 'image/jpeg'; quality: number }> = [
      { mime: 'image/webp', quality: 0.78 },
      { mime: 'image/jpeg', quality: 0.76 },
      { mime: 'image/jpeg', quality: 0.6 },
      { mime: 'image/jpeg', quality: 0.45 },
    ];

    for (const attempt of attempts) {
      const dataUrl = canvas.toDataURL(attempt.mime, attempt.quality);
      if (
        /^data:image\/(webp|jpeg|png);base64,[a-zA-Z0-9+/=]+$/.test(dataUrl) &&
        dataUrl.length <= 85000
      ) {
        return dataUrl;
      }
    }

    throw new Error('A foto comprimida excedeu o limite suportado. Use outra imagem.');
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}
