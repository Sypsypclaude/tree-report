// バックアップ（R9）：記録一式を1つのファイルに書き出す／読み込む
import { listRecords, putRecord, getRecord } from './store.js';

const blobToB64 = b => new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(String(r.result).split(',')[1]); r.onerror = () => rej(r.error); r.readAsDataURL(b); });
const b64ToBlob = (s, type) => { const bin = atob(s); const u = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i); return new Blob([u], { type }); };

export async function exportFile() {
  const recs = await listRecords();
  const out = [];
  for (const r of recs) {
    const { photo, thumb, ...rest } = r;
    out.push({ ...rest, photo: photo ? await blobToB64(photo) : null, thumb: thumb ? await blobToB64(thumb) : null });
  }
  const d = new Date(), p = n => String(n).padStart(2, '0');
  const name = `tree-report_${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}.json`;
  const file = new File([JSON.stringify({ app: 'tree-report', version: 1, exportedAt: Date.now(), records: out })], name, { type: 'application/json' });
  return { file, count: out.length };
}

export async function importFile(file) {
  const data = JSON.parse(await file.text());
  if (data?.app !== 'tree-report' || !Array.isArray(data.records)) throw new Error('ツリー報告のバックアップではありません');
  let added = 0, skipped = 0;
  for (const r of data.records) {
    if (!r?.id) continue;
    if (await getRecord(r.id)) { skipped++; continue; }
    await putRecord({ ...r, photo: r.photo ? b64ToBlob(r.photo, 'image/jpeg') : null, thumb: r.thumb ? b64ToBlob(r.thumb, 'image/jpeg') : null });
    added++;
  }
  return { added, skipped };
}
