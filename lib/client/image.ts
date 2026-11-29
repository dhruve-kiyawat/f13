'use client';
/** Downscale a camera photo to ≤1024 px JPEG so uploads stay small (Vercel body limit, faster F13). */
export async function prepareImage(file: File, max = 1024): Promise<string> {
  if (!/^image\/(png|jpe?g|webp|heic|heif)$/i.test(file.type) && file.type !== '') throw new Error('Please choose a photo.');
  if (file.size > 20 * 1024 * 1024) throw new Error('That photo is too large.');
  const bmp = await createImageBitmap(file);
  const scale = Math.min(1, max / Math.max(bmp.width, bmp.height));
  const w = Math.round(bmp.width * scale);
  const h = Math.round(bmp.height * scale);
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const g = canvas.getContext('2d')!;
  g.fillStyle = '#fff';
  g.fillRect(0, 0, w, h);
  g.drawImage(bmp, 0, 0, w, h);
  bmp.close();
  return canvas.toDataURL('image/jpeg', 0.85);
}
