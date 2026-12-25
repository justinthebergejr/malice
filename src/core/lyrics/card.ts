/** Draws a lyric card: the lines on a color from the cover, with the song under them. */
export interface CardContent { lines: string[]; title: string; artist: string; cover: ImageBitmap | null }

const SIZE = 1080;
const PAD = 96;
const FONT = "'Segoe UI Variable Display', 'Segoe UI', -apple-system, BlinkMacSystemFont, system-ui, sans-serif";

/** Break text to a width; a single word wider than the card is split by letters. */
export function wrap(text: string, width: number, measure: (text: string) => number): string[] {
  const rows: string[] = [];
  let row = '';
  for (const word of text.split(/\s+/u).filter(Boolean)) {
    const next = row ? `${row} ${word}` : word;
    if (measure(next) <= width) { row = next; continue; }
    if (row) rows.push(row);
    row = '';
    for (const letter of word) {
      if (row && measure(row + letter) > width) { rows.push(row); row = ''; }
      row += letter;
    }
  }
  if (row) rows.push(row);
  return rows;
}

/** The cover's average color, darkened until white text reads on it. */
function background(cover: ImageBitmap | null): string {
  if (!cover) return '#28272e';
  const small = document.createElement('canvas');
  small.width = 1;
  small.height = 1;
  const pen = small.getContext('2d');
  if (!pen) return '#28272e';
  pen.imageSmoothingQuality = 'high';
  pen.drawImage(cover, 0, 0, 1, 1);
  const [r, g, b] = pen.getImageData(0, 0, 1, 1).data;
  const light = (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
  const scale = light > 0.3 ? 0.3 / light : 1;
  return `rgb(${[r, g, b].map((c) => Math.round(c * scale)).join(' ')})`;
}

export function drawCard(canvas: HTMLCanvasElement, { lines, title, artist, cover }: CardContent): void {
  canvas.width = SIZE;
  canvas.height = SIZE;
  const pen = canvas.getContext('2d');
  if (!pen) return;
  pen.fillStyle = background(cover);
  pen.fillRect(0, 0, SIZE, SIZE);
  pen.fillStyle = '#ffffff';
  pen.textBaseline = 'top';
  const width = SIZE - PAD * 2;
  const room = SIZE - PAD * 2 - 180;
  // The largest type that fits every line.
  let size = 84;
  let rows: string[][] = [];
  for (; size >= 28; size -= 4) {
    pen.font = `800 ${size}px ${FONT}`;
    rows = lines.map((line) => wrap(line, width, (text) => pen.measureText(text).width));
    if (rows.flat().length * size * 1.18 + (lines.length - 1) * size * 0.35 <= room) break;
  }
  let y = PAD;
  for (const line of rows) {
    for (const row of line) { pen.fillText(row, PAD, y); y += size * 1.18; }
    y += size * 0.35;
  }
  const foot = SIZE - PAD - 120;
  let x = PAD;
  if (cover) {
    pen.save();
    pen.beginPath();
    pen.roundRect(PAD, foot, 120, 120, 12);
    pen.clip();
    const side = Math.min(cover.width, cover.height);
    pen.drawImage(cover, (cover.width - side) / 2, (cover.height - side) / 2, side, side, PAD, foot, 120, 120);
    pen.restore();
    x += 148;
  }
  const fit = (text: string) => {
    let shown = text;
    while (shown.length > 1 && pen.measureText(shown).width > SIZE - PAD - x) shown = `${shown.slice(0, -2).trimEnd()}…`;
    return shown;
  };
  pen.font = `700 36px ${FONT}`;
  pen.fillText(fit(title), x, foot + 18);
  pen.globalAlpha = 0.75;
  pen.font = `500 30px ${FONT}`;
  pen.fillText(fit(artist), x, foot + 66);
  pen.globalAlpha = 1;
}
