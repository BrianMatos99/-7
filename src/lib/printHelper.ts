export interface SmartPrintOptions {
  element?: HTMLElement | null;
  title: string;
  filenameBase: string;
  onNotify?: (message: string, tone?: 'success' | 'info' | 'error') => void;
}

function sanitizeFilename(name: string): string {
  return (
    name
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-zA-Z0-9_-]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .toLowerCase() || 'documento-ideal-otica'
  );
}

function escapeHtmlText(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function collectDocumentCssText(): string {
  const chunks: string[] = [];
  for (let i = 0; i < document.styleSheets.length; i += 1) {
    const sheet = document.styleSheets[i];
    try {
      const rules = sheet.cssRules;
      if (!rules) continue;
      for (let j = 0; j < rules.length; j += 1) {
        chunks.push(rules[j].cssText);
      }
    } catch {
      // Ignora stylesheets cross-origin sem CORS (ex.: Google Fonts)
    }
  }
  return chunks.join('\n');
}

function cloneForPrintableDocument(sourceEl: HTMLElement): HTMLElement {
  const clone = sourceEl.cloneNode(true) as HTMLElement;
  clone.querySelectorAll('script, .no-print').forEach((node) => node.remove());

  // Converte imagens carregadas para dataURL embutido ou URL absoluta para funcionar offline
  const origImgs = Array.from(sourceEl.querySelectorAll('img'));
  const cloneImgs = Array.from(clone.querySelectorAll('img'));

  cloneImgs.forEach((cImg, idx) => {
    const oImg = origImgs[idx];
    if (!oImg) return;
    if (oImg.complete && oImg.naturalWidth > 0) {
      try {
        const canvas = document.createElement('canvas');
        canvas.width = oImg.naturalWidth;
        canvas.height = oImg.naturalHeight;
        const ctx = canvas.getContext('2d');
        if (ctx) {
          ctx.drawImage(oImg, 0, 0);
          cImg.src = canvas.toDataURL('image/png');
          return;
        }
      } catch {
        // Fallback para URL absoluta
      }
    }
    const rawAttr = cImg.getAttribute('src') || '';
    if (rawAttr.startsWith('/')) {
      cImg.src = `${window.location.origin}${rawAttr}`;
    }
  });

  return clone;
}

export function downloadPrintableHtml(options: SmartPrintOptions): boolean {
  const sourceEl = options.element || document.querySelector('main');
  if (!sourceEl) {
    options.onNotify?.('Conteúdo para impressão não encontrado.', 'error');
    return false;
  }

  const clone = cloneForPrintableDocument(sourceEl);
  const safeTitle = escapeHtmlText(options.title);
  const cssText = collectDocumentCssText();

  const html = `<!doctype html>
<html lang="pt-BR">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${safeTitle}</title>
  <style>
    ${cssText}
    html, body {
      background: #f8fafc !important;
      color: #0f172a !important;
      margin: 0 !important;
      padding: 0 !important;
      font-family: system-ui, -apple-system, sans-serif;
    }
    .standalone-toolbar {
      position: sticky;
      top: 0;
      z-index: 50;
      background: #0b0a09;
      color: #f5f2eb;
      border-bottom: 1px solid rgba(212, 175, 55, 0.35);
      padding: 12px 20px;
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
    }
    .standalone-toolbar button {
      background: linear-gradient(135deg, #fff1a8 0%, #f5c451 50%, #d4af37 100%);
      color: #050506;
      border: 1px solid #d4af37;
      border-radius: 8px;
      padding: 8px 16px;
      font-size: 13px;
      font-weight: 700;
      cursor: pointer;
    }
    .standalone-sheet-wrap {
      max-width: 760px;
      margin: 24px auto;
      padding: 0 16px;
    }
    .standalone-sheet-wrap .tech-surface,
    .standalone-sheet-wrap .print-sheet-card {
      background: #ffffff !important;
      background-image: none !important;
      color: #0f172a !important;
      box-shadow: 0 8px 24px rgba(15, 23, 42, 0.08) !important;
      border: 1px solid #cbd5e1 !important;
    }
    @media print {
      .standalone-toolbar {
        display: none !important;
      }
      html, body {
        background: #ffffff !important;
      }
      .standalone-sheet-wrap {
        margin: 0 !important;
        padding: 0 !important;
        max-width: 100% !important;
      }
      .standalone-sheet-wrap .tech-surface,
      .standalone-sheet-wrap .print-sheet-card {
        border: none !important;
        box-shadow: none !important;
      }
    }
  </style>
</head>
<body>
  <div class="standalone-toolbar">
    <span style="font-size:13px;font-weight:600;">${safeTitle}</span>
    <button type="button" onclick="window.print()">Imprimir / Salvar em PDF</button>
  </div>
  <main class="standalone-sheet-wrap">
    ${clone.outerHTML}
  </main>
  <script>
    window.addEventListener('load', function () {
      setTimeout(function () {
        try { window.print(); } catch (e) {}
      }, 250);
    });
  </script>
</body>
</html>`;

  const blob = new Blob([html], { type: 'text/html;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `${sanitizeFilename(options.filenameBase)}.html`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  return true;
}

export function triggerSmartPrint(options: SmartPrintOptions): void {
  const sourceEl = options.element || null;

  // Isola o card específico no DOM para impressão nativa limpa em papel branco
  let portal: HTMLDivElement | null = null;
  if (sourceEl) {
    const existing = document.getElementById('ideal-print-portal');
    if (existing) existing.remove();
    portal = document.createElement('div');
    portal.id = 'ideal-print-portal';
    portal.appendChild(cloneForPrintableDocument(sourceEl));
    document.body.appendChild(portal);
    document.body.classList.add('ideal-print-portal-active');
  }

  let beforePrintFired = false;
  let cleaned = false;
  const cleanupPortal = () => {
    if (cleaned) return;
    cleaned = true;
    window.removeEventListener('beforeprint', onBeforePrint);
    window.removeEventListener('afterprint', cleanupPortal);
    if (portal && portal.parentNode) {
      portal.parentNode.removeChild(portal);
    }
    document.body.classList.remove('ideal-print-portal-active');
  };

  const onBeforePrint = () => {
    beforePrintFired = true;
  };
  window.addEventListener('beforeprint', onBeforePrint);
  window.addEventListener('afterprint', cleanupPortal);

  const startedAt = performance.now();
  try {
    window.print();
  } catch {
    // Bloqueio em iframe sandboxed
  }
  const elapsed = performance.now() - startedAt;

  const nativePrintWorked = beforePrintFired || elapsed > 120;
  if (nativePrintWorked) {
    // Garante limpeza mesmo se algum navegador não disparar afterprint
    window.setTimeout(cleanupPortal, 5000);
    return;
  }

  cleanupPortal();

  // Fallback automático quando o iframe da prévia bloqueia window.print()
  const downloaded = downloadPrintableHtml(options);
  if (downloaded) {
    options.onNotify?.(
      'Impressão direta bloqueada na prévia: arquivo imprimível baixado (HTML/PDF) — abra para imprimir.',
      'info'
    );
  }
}
