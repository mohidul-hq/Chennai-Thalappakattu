import { PaperWidth } from './types';

export class TextFormatter {
  readonly width: number;

  constructor(paperWidth: PaperWidth = '80mm') {
    this.width = paperWidth === '58mm' ? 32 : 48;
  }

  divider(char: '-' | '=' | '*' = '-'): string {
    return char.repeat(this.width);
  }

  center(text: string): string {
    const clean = this.sanitize(text);
    if (clean.length >= this.width) return clean.slice(0, this.width);
    const leftPad = Math.floor((this.width - clean.length) / 2);
    const rightPad = this.width - clean.length - leftPad;
    return ' '.repeat(leftPad) + clean + ' '.repeat(rightPad);
  }

  leftRight(left: string, right: string): string {
    const cleanLeft = this.sanitize(left);
    const cleanRight = this.sanitize(right);
    const spaceCount = this.width - cleanLeft.length - cleanRight.length;
    if (spaceCount <= 0) {
      // Truncate left if overflow
      const maxLeft = Math.max(0, this.width - cleanRight.length - 1);
      return cleanLeft.slice(0, maxLeft) + ' ' + cleanRight;
    }
    return cleanLeft + ' '.repeat(spaceCount) + cleanRight;
  }

  /**
   * Formats an item row into strict tabular columns.
   * 58mm (32 cols): Item (18 chars), Qty (4 chars), Amount (10 chars)
   * 80mm (48 cols): Item (24 chars), Qty (5 chars), Rate (9 chars), Amount (10 chars)
   */
  formatItemRow(
    name: string,
    quantity: number,
    price?: number,
    amount?: number
  ): string[] {
    const lines: string[] = [];
    const cleanName = this.sanitize(name);
    const qtyStr = `${quantity}x`;
    const amtStr = amount !== undefined ? `Rs.${amount.toFixed(0)}` : '';
    const rateStr = price !== undefined ? `Rs.${price.toFixed(0)}` : '';

    if (this.width === 32) {
      // 58mm layout: Name (18) | Qty (4) | Amt (10)
      const nameColWidth = 18;
      const qtyColWidth = 4;
      const amtColWidth = 10;

      const wrappedName = this.wrapText(cleanName, nameColWidth);
      const firstLineName = wrappedName[0].padEnd(nameColWidth, ' ');
      const firstLineQty = qtyStr.padStart(qtyColWidth, ' ');
      const firstLineAmt = amtStr.padStart(amtColWidth, ' ');

      lines.push(`${firstLineName}${firstLineQty}${firstLineAmt}`);

      for (let i = 1; i < wrappedName.length; i++) {
        lines.push(wrappedName[i].padEnd(this.width, ' '));
      }
    } else {
      // 80mm layout: Name (24) | Qty (5) | Rate (9) | Amt (10)
      const nameColWidth = 24;
      const qtyColWidth = 5;
      const rateColWidth = 9;
      const amtColWidth = 10;

      const wrappedName = this.wrapText(cleanName, nameColWidth);
      const firstLineName = wrappedName[0].padEnd(nameColWidth, ' ');
      const firstLineQty = qtyStr.padStart(qtyColWidth, ' ');
      const firstLineRate = rateStr.padStart(rateColWidth, ' ');
      const firstLineAmt = amtStr.padStart(amtColWidth, ' ');

      lines.push(`${firstLineName}${firstLineQty}${firstLineRate}${firstLineAmt}`);

      for (let i = 1; i < wrappedName.length; i++) {
        lines.push(wrappedName[i].padEnd(this.width, ' '));
      }
    }

    return lines;
  }

  /**
   * KOT Item Row (Name & Qty & Notes)
   */
  formatKOTItemRow(name: string, quantity: number, notes?: string): string[] {
    const lines: string[] = [];
    const cleanName = this.sanitize(name);
    const qtyStr = `[ ${quantity}x ]`;

    const qtyColWidth = 8;
    const nameColWidth = this.width - qtyColWidth;

    const wrappedName = this.wrapText(cleanName, nameColWidth);
    const firstLineQty = qtyStr.padStart(qtyColWidth, ' ');
    const firstLineName = (wrappedName[0] || '').padEnd(nameColWidth, ' ');

    lines.push(`${firstLineQty} ${firstLineName}`.slice(0, this.width));

    for (let i = 1; i < wrappedName.length; i++) {
      lines.push(`         ${wrappedName[i]}`.slice(0, this.width));
    }

    if (notes) {
      const cleanNotes = `* Note: ${this.sanitize(notes)}`;
      const wrappedNotes = this.wrapText(cleanNotes, this.width - 9);
      for (const n of wrappedNotes) {
        lines.push(`         ${n}`);
      }
    }

    return lines;
  }

  wrapText(text: string, maxWidth: number): string[] {
    if (text.length <= maxWidth) return [text];
    const words = text.split(' ');
    const lines: string[] = [];
    let currentLine = '';

    for (const word of words) {
      if ((currentLine + (currentLine ? ' ' : '') + word).length <= maxWidth) {
        currentLine += (currentLine ? ' ' : '') + word;
      } else {
        if (currentLine) lines.push(currentLine);
        if (word.length > maxWidth) {
          // Hard split very long single words
          for (let i = 0; i < word.length; i += maxWidth) {
            lines.push(word.slice(i, i + maxWidth));
          }
          currentLine = '';
        } else {
          currentLine = word;
        }
      }
    }

    if (currentLine) lines.push(currentLine);
    return lines.length > 0 ? lines : [''];
  }

  sanitize(text: string): string {
    if (!text) return '';
    return text
      .replace(/₹/g, 'Rs.')
      .replace(/[\u2018\u2019]/g, "'")
      .replace(/[\u201C\u201D]/g, '"')
      .replace(/[\u2013\u2014]/g, '-')
      .replace(/[^\x20-\x7E\n]/g, ''); // Keep clean printable ASCII for thermal heads
  }
}
