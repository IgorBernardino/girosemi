(function () {
  'use strict';

  async function loadPhoto(photo) {
    const source = new URL(photo.src);
    const stockPhoto = source.origin === 'https://s3.amazonaws.com' &&
      /^\/adset\.images\/[a-f0-9-]{36}\d{14}\.(png|jpe?g|webp)$/.test(source.pathname);
    const url = stockPhoto ? 'fotos-proposta/' + source.pathname.split('/').pop() : source.href;
    const response = await fetch(url, { credentials: 'omit', referrerPolicy: 'no-referrer', signal: AbortSignal.timeout(8000) });
    if (!response.ok) throw new Error('Foto indisponível');
    const bitmap = await createImageBitmap(await response.blob());
    try {
      const canvas = document.createElement('canvas');
      const scale = Math.min(1, 1200 / Math.max(bitmap.width, bitmap.height));
      canvas.width = Math.max(1, Math.round(bitmap.width * scale));
      canvas.height = Math.max(1, Math.round(bitmap.height * scale));
      canvas.getContext('2d', { alpha: false }).drawImage(bitmap, 0, 0, canvas.width, canvas.height);
      return { data: canvas.toDataURL('image/jpeg', .85), ratio: canvas.width / canvas.height };
    } finally {
      bitmap.close();
    }
  }

  async function create(article, name) {
    const PDF = window.jspdf?.jsPDF;
    if (!PDF) throw new Error('Geração de PDF indisponível');
    const images = [...article.querySelectorAll('.proposal-photo-grid img')];
    const results = await Promise.allSettled(images.map(loadPhoto));
    const photos = results.filter((result) => result.status === 'fulfilled').map((result) => result.value);
    const missing = images.length - photos.length;
    const pdf = new PDF({ format: 'a4', compress: true, putOnlyUsedFonts: true });
    pdf.setProperties({ title: 'Proposta comercial - Comeri Seminovos' });
    const margin = 12;
    const right = 198;
    const width = right - margin;
    const navy = '#163d69';
    const muted = '#435471';
    let y = 15;

    const text = (selector) => article.querySelector(selector)?.textContent.trim() ?? '';
    function reserve(height) {
      if (y + height > 285) {
        pdf.addPage();
        y = 15;
      }
    }
    function font(size, bold, color) {
      pdf.setFont('helvetica', bold ? 'bold' : 'normal');
      pdf.setFontSize(size);
      pdf.setTextColor(color);
    }
    function paragraph(value, size = 10, bold = false, color = muted) {
      if (!value) return;
      font(size, bold, color);
      const step = size * .44;
      for (const line of pdf.splitTextToSize(value, width)) {
        reserve(step);
        pdf.text(line, margin, y, { baseline: 'top' });
        y += step;
      }
    }
    function linkedText(label, href) {
      reserve(5);
      font(9, true, navy);
      pdf.textWithLink(label, margin, y, { url: href });
      y += 5;
    }

    paragraph(text('.proposal-document-brand'), 9, true, navy);
    y += 1.5;
    const titleTop = y;
    paragraph(text('h2'), 23, true, navy);
    font(9, false, muted);
    pdf.text(text('time'), right, titleTop + 4.5, { align: 'right', baseline: 'top' });
    y += 2;
    pdf.setDrawColor(navy);
    pdf.line(margin, y, right, y);
    y += 7;
    paragraph(text('.proposal-document-vehicle p'), 10);
    paragraph(text('.proposal-document-vehicle h3'), 14, true, navy);
    paragraph(text('.proposal-document-vehicle p:nth-of-type(2)'));
    y += 3;

    if (photos.length) {
      const box = photos.length === 1 ? 100 : (width - (photos.length - 1) * 3) / photos.length;
      const height = Math.min(56, box * .75);
      reserve(height + 4);
      photos.forEach(({ data, ratio }, index) => {
        const w = Math.min(box, height * ratio);
        const h = w / ratio;
        pdf.addImage(data, 'JPEG', margin + index * (box + 3) + (box - w) / 2, y + (height - h) / 2, w, h);
      });
      y += height + 4;
      const caption = article.querySelector('.proposal-photo-caption');
      if (caption) {
        const attribution = [...caption.querySelectorAll('a')];
        const label = caption.cloneNode(true);
        for (const link of label.querySelectorAll('a')) link.remove();
        paragraph(label.textContent.trim().replace(/\s*·\s*$/, ''), 8, true, '#794500');
        y += 3;
        for (const link of attribution) linkedText(link.textContent, link.href);
      }
    }
    const album = article.querySelector('.proposal-album');
    if (album) linkedText(album.textContent, album.href);

    y += 5;
    reserve(15);
    paragraph(text('.proposal-document-terms h3'), 13, true, navy);
    paragraph(text('.proposal-document-terms > p'));
    y += 6;
    for (const row of article.querySelectorAll('.proposal-document-terms .summary > div')) {
      reserve(8);
      const highlight = row.classList.contains('highlight');
      if (highlight) {
        pdf.setFillColor('#edf3fc');
        pdf.roundedRect(margin, y - 4.6, width, 7, 1.6, 1.6, 'F');
      } else {
        pdf.setDrawColor('#dde4ed');
        pdf.line(margin, y - 4.4, right, y - 4.4);
      }
      font(10, highlight, muted);
      pdf.text(row.querySelector('dt').textContent, margin + 2, y);
      font(highlight ? 12 : 10, true, navy);
      pdf.text(row.querySelector('dd').textContent, right - 2, y, { align: 'right' });
      y += 7;
    }
    paragraph(text('.proposal-document-small'), 9);
    const notes = text('.proposal-document-note p');
    if (notes) {
      y += 4;
      reserve(12);
      paragraph('Observações', 12, true, navy);
      paragraph(notes);
    }

    const safeName = name.normalize('NFD').replace(/\p{Diacritic}/gu, '')
      .replace(/[^a-z0-9]+/gi, '-').replace(/^-|-$/g, '').slice(0, 60);
    const filename = safeName ? `Proposta-Comeri-${safeName}.pdf` : 'Proposta-Comeri.pdf';
    return { file: new File([pdf.output('blob')], filename, { type: 'application/pdf' }), missing };
  }

  window.GiroProposalPdf = { create };
})();
