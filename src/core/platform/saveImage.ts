import { invoke } from './bridge';
import { isTauri } from './runtime';

/** Both resolve to whether it happened (false: the listener cancelled). */
export async function copyImage(image: Promise<Blob>): Promise<boolean> {
  // The promise goes in as it is: WebKit only allows this directly from the click.
  await navigator.clipboard.write([new ClipboardItem({ 'image/png': image })]);
  return true;
}

export async function saveImage(image: Promise<Blob>, name: string): Promise<boolean> {
  const blob = await image;
  const file = `${name.replace(/[\\/:*?"<>|\u0000-\u001f]/gu, ' ').trim().slice(0, 80) || 'lyrics'}.png`;
  if (isTauri()) return invoke<boolean>('save_image', { name: file, bytes: Array.from(new Uint8Array(await blob.arrayBuffer())) });
  const link = document.createElement('a');
  link.href = URL.createObjectURL(blob);
  link.download = file;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 10_000);
  return true;
}
