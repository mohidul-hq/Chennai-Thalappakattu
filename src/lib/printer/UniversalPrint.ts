import { PaperWidth } from './types';

export class UniversalPrinter {
  /**
   * Prints receipt HTML in an isolated hidden iframe.
   * This prevents freezing the main application UI thread and stops
   * browser re-rendering artifacts on the POS screen.
   */
  static printHtml(htmlContent: string, paperWidth: PaperWidth = '80mm'): Promise<boolean> {
    return new Promise((resolve) => {
      if (typeof window === 'undefined') {
        resolve(false);
        return;
      }

      // Create isolated temporary print iframe
      const iframeId = `thermal-print-iframe-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
      const iframe = document.createElement('iframe');
      iframe.id = iframeId;
      iframe.className = 'thermal-print-temp-frame';
      iframe.style.position = 'fixed';
      iframe.style.right = '0';
      iframe.style.bottom = '0';
      iframe.style.width = '0';
      iframe.style.height = '0';
      iframe.style.border = '0';
      iframe.style.visibility = 'hidden';

      document.body.appendChild(iframe);

      const widthMm = paperWidth === '58mm' ? '58mm' : '80mm';
      const printableMm = paperWidth === '58mm' ? '48mm' : '72mm';

      const fullDocument = `
        <!DOCTYPE html>
        <html>
        <head>
          <meta charset="utf-8">
          <title>Receipt Print</title>
          <style>
            @page {
              size: ${widthMm} auto;
              margin: 0;
            }
            @media print {
              html, body {
                margin: 0 !important;
                padding: 0 !important;
                background: #ffffff !important;
                color: #000000 !important;
              }
              .no-print {
                display: none !important;
              }
            }
            body {
              font-family: 'Courier New', Courier, monospace, -apple-system, BlinkMacSystemFont;
              font-size: ${paperWidth === '58mm' ? '11px' : '12px'};
              line-height: 1.25;
              color: #000000;
              background: #ffffff;
              width: ${printableMm};
              margin: 0 auto;
              padding: 4mm 2mm;
              box-sizing: border-box;
              -webkit-print-color-adjust: exact;
              print-color-adjust: exact;
            }
            * {
              box-sizing: border-box;
            }
            .center { text-align: center; }
            .left { text-align: left; }
            .right { text-align: right; }
            .bold { font-weight: 700; }
            .double-size {
              font-size: ${paperWidth === '58mm' ? '15px' : '18px'};
              font-weight: 800;
              letter-spacing: 0.5px;
            }
            .divider-dash {
              border-top: 1px dashed #000000;
              margin: 5px 0;
            }
            .divider-double {
              border-top: 1px solid #000000;
              border-bottom: 1px solid #000000;
              height: 2px;
              margin: 6px 0;
            }
            table {
              width: 100%;
              border-collapse: collapse;
            }
            th, td {
              padding: 2px 0;
              vertical-align: top;
            }
            .qr-container {
              display: flex;
              flex-direction: column;
              align-items: center;
              justify-content: center;
              margin: 6px 0;
            }
            .qr-container img {
              image-rendering: pixelated;
              width: 100px;
              height: 100px;
            }
          </style>
        </head>
        <body>
          ${htmlContent}
          <script>
            window.onload = function() {
              window.focus();
              try {
                window.print();
              } catch(e) {
                console.error('Print error:', e);
              }
            };
          </script>
        </body>
        </html>
      `;

      const doc = iframe.contentWindow?.document || iframe.contentDocument;
      if (!doc) {
        iframe.remove();
        resolve(false);
        return;
      }

      doc.open();
      doc.write(fullDocument);
      doc.close();

      // Clean up after 15 seconds or when user closes print dialog
      setTimeout(() => {
        try {
          iframe.remove();
        } catch {
          // ignore
        }
        resolve(true);
      }, 3000);
    });
  }
}
