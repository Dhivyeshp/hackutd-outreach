import { api } from './client-api';
import { MAX_FILE, MAX_MAIL, sizeText, typeOf, type ChatFileInfo } from './file-types';

/** Upload one file for an email. Big ones go in pieces, because one request can't carry more than 4 MB. */
export async function uploadForMail(f: File): Promise<ChatFileInfo> {
  if (!typeOf(f.name)) throw new Error(`SPARK can't take ${f.name}. Try a PDF, an Office document or a picture`);
  if (f.size > MAX_MAIL) throw new Error(`${f.name} is over ${sizeText(MAX_MAIL)}. Put it in Google Drive and paste the link`);
  let saved = await api<ChatFileInfo>(`/api/files?name=${encodeURIComponent(f.name)}`, { file: f.slice(0, MAX_FILE) });
  while (saved.size < f.size) saved = await api<ChatFileInfo>(`/api/files/${saved.id}?at=${saved.size}`, { file: f.slice(saved.size, saved.size + MAX_FILE), method: 'PUT' });
  return saved;
}
