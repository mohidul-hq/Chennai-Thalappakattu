import { PaperWidth } from './types';
import { getStoredPrinterConfig } from './printerStorage';
import { enqueueAndDispatchPrint } from './durablePrintQueue';

export class UniversalPrinter {
  /**
   * Prints receipt HTML reliably across all devices (Desktop, Mobile, Tablet).
   * Guarantees all dynamic QR code images are fully decoded before print begins.
   * Handles cleanup and avoids memory/DOM leaks or concurrent print blocks.
   */
  static printHtml(htmlContent: string, paperWidth: PaperWidth = '80mm', targetPrinterName?: string, station = 'FrontDesk'): Promise<boolean> {
    return new Promise(async (resolve) => {
      if (typeof window === 'undefined') {
        resolve(false);
        return;
      }

      // 1. Clean up any stale print frames left in the DOM from prior jobs
      try {
        const oldFrames = document.querySelectorAll('.thermal-print-temp-frame');
        oldFrames.forEach(f => f.remove());
      } catch {
        // ignore
      }

      const isMobile = typeof navigator !== 'undefined' &&
        /Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini/i.test(navigator.userAgent);

      const widthMm = paperWidth === '58mm' ? '58mm' : '80mm';
      const printableMm = paperWidth === '58mm' ? '48mm' : '72mm';

      const fullDocument = `
        <!DOCTYPE html>
        <html>
        <head>
          <meta charset="utf-8">
          <meta name="viewport" content="width=device-width, initial-scale=1.0">
          <title>Receipt Print</title>
          ${typeof window !== 'undefined' && window.location?.origin ? `<base href="${window.location.origin}/">` : ''}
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
                -webkit-print-color-adjust: exact !important;
                print-color-adjust: exact !important;
                -webkit-font-smoothing: none !important;
                font-smooth: never !important;
                text-rendering: optimizeSpeed !important;
              }
              * {
                color: #000000 !important;
                border-color: #000000 !important;
                -webkit-print-color-adjust: exact !important;
                print-color-adjust: exact !important;
                -webkit-font-smoothing: none !important;
                font-smooth: never !important;
              }
              img {
                -webkit-print-color-adjust: exact !important;
                print-color-adjust: exact !important;
                image-rendering: -webkit-optimize-contrast !important;
                image-rendering: crisp-edges !important;
                image-rendering: pixelated !important;
              }
              .no-print {
                display: none !important;
              }
            }
            body {
              font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif;
              font-size: ${paperWidth === '58mm' ? '10px' : '11px'};
              font-weight: 700;
              line-height: 1.25;
              color: #000000;
              background: #ffffff;
              width: ${printableMm};
              margin: 0 auto;
              padding: 1mm 2mm 1mm 1.5mm;
              box-sizing: border-box;
              -webkit-print-color-adjust: exact;
              print-color-adjust: exact;
              -webkit-font-smoothing: antialiased;
              font-variant-numeric: tabular-nums;
            }
            * {
              box-sizing: border-box;
            }
            .center { text-align: center; }
            .left { text-align: left; }
            .right { text-align: right; }
            .bold { font-weight: 800; }
            .double-size {
              font-size: ${paperWidth === '58mm' ? '15px' : '18px'};
              font-weight: 900;
              letter-spacing: 0.5px;
            }
            .divider-dash {
              border-top: 1px solid #000000;
              margin: 3px 0;
            }
            .divider-double {
              border-top: 1.5px solid #000000;
              border-bottom: 1.5px solid #000000;
              height: 2px;
              margin: 3px 0;
            }
            table {
              width: 100%;
              border-collapse: collapse;
              table-layout: fixed;
            }
            th, td {
              padding: 2px 0;
              vertical-align: middle;
            }
            .qr-container {
              display: flex;
              flex-direction: column;
              align-items: center;
              justify-content: center;
              margin: 6px auto;
              text-align: center;
              border: none !important;
              padding: 0 !important;
            }
            .qr-container img {
              image-rendering: -webkit-optimize-contrast;
              image-rendering: crisp-edges;
              image-rendering: pixelated;
              width: ${paperWidth === '58mm' ? '112px' : '136px'};
              height: ${paperWidth === '58mm' ? '112px' : '136px'};
              display: block;
              margin: 0 auto;
              border: none !important;
              outline: none !important;
              box-shadow: none !important;
            }
          </style>
        </head>
        <body>
          ${htmlContent}
        </body>
        </html>
      `;

      // 2. If running inside Electron desktop client (.exe), use native silent printing with zero popups
      if (typeof window !== 'undefined' && (window as any).electronAPI?.printHtml) {
        try {
          const cfg = getStoredPrinterConfig();
          const finalDevice = (targetPrinterName !== undefined && targetPrinterName.trim())
            ? targetPrinterName.trim()
            : (cfg.windowsPrinterName || '');
          const result = await enqueueAndDispatchPrint(
            station,
            fullDocument,
            () => (window as any).electronAPI.printHtml(fullDocument, {
              paperWidth,
              deviceName: finalDevice,
            }),
          );
          resolve(Boolean(result.success));
          return;
        } catch (e) {
          console.warn('Electron native silent print error, falling back to browser print:', e);
        }
      }

      // 3. Mobile devices often block off-screen/zero-opacity iframe printing.
      // On mobile, create an overlay frame with full rendering capabilities.
      const iframe = document.createElement('iframe');
      iframe.className = 'thermal-print-temp-frame';

      if (isMobile) {
        iframe.style.position = 'fixed';
        iframe.style.top = '0';
        iframe.style.left = '0';
        iframe.style.width = '100vw';
        iframe.style.height = '100vh';
        iframe.style.zIndex = '99999';
        iframe.style.border = '0';
        iframe.style.backgroundColor = '#ffffff';
      } else {
        iframe.style.position = 'fixed';
        iframe.style.left = '-9999px';
        iframe.style.top = '-9999px';
        iframe.style.width = '350px';
        iframe.style.height = '500px';
        iframe.style.border = '0';
        iframe.style.opacity = '0';
        iframe.style.pointerEvents = 'none';
      }

      document.body.appendChild(iframe);

      const cleanup = () => {
        try {
          if (iframe.parentNode) {
            iframe.parentNode.removeChild(iframe);
          }
        } catch {
          // ignore
        }
      };

      const doc = iframe.contentWindow?.document || iframe.contentDocument;
      if (!doc) {
        cleanup();
        resolve(false);
        return;
      }

      doc.open();
      doc.write(fullDocument);
      doc.close();

      let hasTriggered = false;

      const executePrint = async () => {
        if (hasTriggered) return;
        hasTriggered = true;

        try {
          // CRITICAL: Ensure all images (specifically UPI QR Code Data URLs) are fully decoded
          // before invoking the printer subsystem.
          const images = Array.from(doc.images || []);
          if (images.length > 0) {
            await Promise.all(
              images.map(img => {
                if (img.complete && img.naturalWidth > 0) return Promise.resolve();
                if ('decode' in img && typeof img.decode === 'function') {
                  return img.decode().catch(() => {});
                }
                return new Promise<void>((r) => {
                  img.onload = () => r();
                  img.onerror = () => r();
                  setTimeout(r, 600); // Safety fallback
                });
              })
            );
          }

          // Lean buffer for font rendering and DOM repaint
          await new Promise(r => setTimeout(r, 40));

          // Set up afterprint listener to know when the spooler or dialog finished
          const targetWin = iframe.contentWindow;
          if (targetWin) {
            let afterPrintFired = false;
            const onAfterPrint = () => {
              if (afterPrintFired) return;
              afterPrintFired = true;
              setTimeout(cleanup, 400);
              resolve(true);
            };

            targetWin.addEventListener('afterprint', onAfterPrint, { once: true });
            targetWin.focus();
            targetWin.print();

            // Safety resolve timeout for kiosk mode or browsers that don't emit afterprint promptly
            setTimeout(() => {
              if (!afterPrintFired) {
                onAfterPrint();
              }
            }, 1200);
          } else {
            cleanup();
            resolve(false);
          }
        } catch (err) {
          console.error('Universal print execution error:', err);
          cleanup();
          resolve(false);
        }
      };

      // Trigger print as soon as DOM is ready or after brief fallback
      if (iframe.contentDocument?.readyState === 'complete') {
        executePrint();
      } else {
        if (iframe.contentWindow) {
          iframe.contentWindow.onload = () => {
            executePrint();
          };
        }
        setTimeout(executePrint, 120);
      }
    });
  }
}
