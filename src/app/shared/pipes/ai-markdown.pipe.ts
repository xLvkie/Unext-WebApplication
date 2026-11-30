import { Pipe, PipeTransform, inject } from '@angular/core';
import { DomSanitizer, SafeHtml } from '@angular/platform-browser';

@Pipe({
  name: 'aiMarkdown',
  standalone: true
})
export class AiMarkdownPipe implements PipeTransform {
  private readonly sanitizer = inject(DomSanitizer);

  transform(value: string | null | undefined): SafeHtml {
    if (!value) {
      return '';
    }

    // Aqui se implementa un parser de Markdown muy básico para convertir texto plano en HTML seguro, evitando la ejecución de código malicioso y preservando el formato deseado. :V
    // 1. Normalizar saltos/bytes nulos y escapar HTML peligroso ANTES de emitir etiquetas controladas
    const sanitizedSource = String(value)
      .replace(/\u0000/g, '')
      .replace(/\r\n?/g, '\n')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');

    // 2. Aislar código inline para proteger asteriscos o guiones internos
    const codeTokens: string[] = [];
    let formatted = sanitizedSource.replace(/`([^`\n]+)`/g, (_, code: string) => {
      const idx = codeTokens.length;
      codeTokens.push(
        `<code class="px-1.5 py-0.5 rounded bg-gray-100 text-[#274DEA] font-mono text-[12px]">${code}</code>`
      );
      return `\u0000CODE_${idx}\u0000`;
    });

    // 3. Viñetas al inicio de línea antes de cursivas para evitar colisión con "* "
    formatted = formatted.replace(/^[ \t]*[-*][ \t]+/gm, '• ');

    // 4. Negrita **texto**
    formatted = formatted.replace(
      /\*\*(\S(?:(?!\*\*).)*?\S|\S)\*\*/g,
      '<strong class="font-semibold text-gray-900">$1</strong>'
    );

    // 5. Cursiva *texto*
    formatted = formatted.replace(
      /(^|[^*])\*(\S(?:[^*\n]*?\S)?)\*(?!\*)/g,
      '$1<em class="italic">$2</em>'
    );

    // 6. Saltos de línea a <br> y restauración de fragmentos <code>
    formatted = formatted
      .replace(/\n/g, '<br>')
      .replace(/\u0000CODE_(\d+)\u0000/g, (_, idx: string) => codeTokens[Number(idx)] ?? '');

    return this.sanitizer.bypassSecurityTrustHtml(formatted);
  }
}
