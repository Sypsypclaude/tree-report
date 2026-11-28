// 写真を縮小して保存用・一覧用の画像を作る（位置は縮小前に読むこと）
async function decode(file) {
  try { return await createImageBitmap(file, { imageOrientation: 'from-image' }); }
  catch {
    const url = URL.createObjectURL(file);
    try {
      const img = new Image(); img.decoding = 'async'; img.src = url; await img.decode(); return img;
    } finally { setTimeout(() => URL.revokeObjectURL(url), 1000); }
  }
}

function toBlob(src, w, h, long, q) {
  const s = Math.min(1, long / Math.max(w, h));
  const c = document.createElement('canvas');
  c.width = Math.round(w * s); c.height = Math.round(h * s);
  const g = c.getContext('2d');
  g.imageSmoothingQuality = 'high';
  g.drawImage(src, 0, 0, c.width, c.height);
  return new Promise((res, rej) => c.toBlob(b => b ? res({ blob: b, w: c.width, h: c.height }) : rej(new Error('画像を作れませんでした')), 'image/jpeg', q));
}

export async function makeImages(file) {
  const src = await decode(file);
  const w = src.width || src.naturalWidth, h = src.height || src.naturalHeight;
  const photo = await toBlob(src, w, h, 2048, 0.86);
  const thumb = await toBlob(src, w, h, 360, 0.8);
  src.close?.();
  return { photo: photo.blob, thumb: thumb.blob, w: photo.w, h: photo.h };
}
