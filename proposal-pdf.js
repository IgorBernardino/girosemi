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

  async function loadLogo(logo) {
    const response = await fetch(logo.src, { signal: AbortSignal.timeout(5000) });
    if (!response.ok) throw new Error('Logo indisponível');
    return new Uint8Array(await response.arrayBuffer());
  }

  async function create(article, name) {
    const PDF = window.jspdf?.jsPDF;
    if (!PDF) throw new Error('Geração de PDF indisponível');
    const images = [...article.querySelectorAll('.proposal-photo-grid img')];
    const [logo, results] = await Promise.all([
      loadLogo(article.querySelector('.proposal-document-logo')).catch(() => null),
      Promise.allSettled(images.map(loadPhoto)),
    ]);
    const photos = results.filter((result) => result.status === 'fulfilled').map((result) => result.value);
    const missing = images.length - photos.length;
    const pdf = new PDF({ format: 'a4', compress: true, putOnlyUsedFonts: true });
    pdf.setProperties({ title: 'Proposta comercial - Comeri Seminovos' });
    const margin = 12;
    const right = 198;
    const width = right - margin;
    const navy = '#102644';
    const muted = '#435471';
    const accent = '#24639a';
    const rule = '#dce5ee';
    let y = margin;

    const text = (selector) => article.querySelector(selector)?.textContent.trim() ?? '';
    function reserve(height) {
      if (y + height > 275) {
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
      reserve(6);
      font(9, true, accent);
      pdf.textWithLink(label, margin, y, { url: href });
      y += 6;
    }

    function photoPanel(photo, x, top, width, height) {
      pdf.setFillColor('#f2f5f8');
      pdf.rect(x, top, width, height, 'F');
      const w = Math.min(width, height * photo.ratio);
      const h = w / photo.ratio;
      pdf.addImage(photo.data, 'JPEG', x + (width - w) / 2, top + (height - h) / 2, w, h);
    }

    pdf.setFillColor('#484641');
    pdf.roundedRect(margin, y, width, 24, 2.5, 2.5, 'F');
    if (logo) {
      pdf.addImage(logo, 'PNG', margin + 6, y + 5, 37, 14);
    } else {
      font(15, true, '#ffffff');
      pdf.text('Grupo Comeri', margin + 6, y + 14);
    }
    font(9, true, '#e6eff9');
    pdf.text(text('.proposal-document-brand'), right - 6, y + 13, { align: 'right' });
    y += 30;

    const titleTop = y;
    paragraph(text('h2'), 25, true, navy);
    font(9, false, muted);
    pdf.text(text('time'), right, titleTop + 5, { align: 'right', baseline: 'top' });
    y += 2;
    pdf.setDrawColor(rule);
    pdf.line(margin, y, right, y);
    y += 5;
    paragraph(text('.proposal-document-vehicle p'), 10);
    y += 1;
    paragraph(text('.proposal-document-vehicle h3'), 16, true, navy);
    paragraph(text('.proposal-document-vehicle p:nth-of-type(2)'));
    y += 4;

    if (photos.length) {
      const gap = 3;
      const height = photos.length === 3 ? 74 : 60;
      reserve(height + 8);
      if (photos.length === 3) {
        const main = 118;
        const side = width - main - gap;
        const small = (height - gap) / 2;
        photoPanel(photos[0], margin, y, main, height);
        photoPanel(photos[1], margin + main + gap, y, side, small);
        photoPanel(photos[2], margin + main + gap, y + small + gap, side, small);
      } else {
        const box = photos.length === 1 ? 108 : (width - gap) / 2;
        photos.forEach((photo, index) => photoPanel(photo, margin + index * (box + gap), y, box, height));
      }
      y += height + 5;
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
        pdf.setFillColor(navy);
        pdf.roundedRect(margin, y - 5, width, 7.5, 1.6, 1.6, 'F');
      } else {
        pdf.setDrawColor(rule);
        pdf.line(margin, y - 4.4, right, y - 4.4);
      }
      font(10, highlight, highlight ? '#ffffff' : muted);
      pdf.text(row.querySelector('dt').textContent, margin + 3, y);
      font(highlight ? 12 : 10, true, highlight ? '#ffffff' : navy);
      pdf.text(row.querySelector('dd').textContent, right - 3, y, { align: 'right' });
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

    const pages = pdf.getNumberOfPages();
    for (let page = 1; page <= pages; page++) {
      pdf.setPage(page);
      pdf.setDrawColor(rule);
      pdf.line(margin, 282, right, 282);
      font(8, false, muted);
      pdf.text('Grupo Comeri', margin, 287);
      pdf.text(page + ' / ' + pages, right, 287, { align: 'right' });
    }

    const safeName = name.normalize('NFD').replace(/\p{Diacritic}/gu, '')
      .replace(/[^a-z0-9]+/gi, '-').replace(/^-|-$/g, '').slice(0, 60);
    const filename = safeName ? `Proposta-Comeri-${safeName}.pdf` : 'Proposta-Comeri.pdf';
    return { file: new File([pdf.output('blob')], filename, { type: 'application/pdf' }), missing };
  }

  window.GiroProposalPdf = { create };
})();
