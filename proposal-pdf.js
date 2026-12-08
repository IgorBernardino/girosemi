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
    const rows = (selector) => [...article.querySelectorAll(selector + ' .summary > div')].map((row) => [
      row.querySelector('dt').textContent,
      row.querySelector('dd').textContent,
      row.classList.contains('highlight'),
    ]);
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

    pdf.setFillColor('#dce5ee');
    pdf.rect(0, 0, 210, 4, 'F');
    pdf.setFillColor(navy);
    pdf.rect(0, 0, 108.2, 4, 'F');
    pdf.triangle(108, 0, 115, 0, 108, 4, 'F');
    pdf.setFillColor('#484641');
    pdf.roundedRect(margin, y + 1, 54, 23, 1.8, 1.8, 'F');
    if (logo) {
      pdf.addImage(logo, 'PNG', margin + 6, y + 5, 37, 14);
    } else {
      font(15, true, '#ffffff');
      pdf.text('Grupo Comeri', margin + 6, y + 14);
    }
    font(23, true, navy);
    pdf.text(text('h2').toLocaleUpperCase('pt-BR'), right, y + 8, { align: 'right' });
    font(9, true, muted);
    pdf.text(text('.proposal-document-brand'), right, y + 15, { align: 'right' });
    font(9, false, muted);
    pdf.text('Emitida em ' + text('time'), right, y + 21, { align: 'right' });
    y += 29;

    const client = rows('.proposal-document-client');
    const clientWidths = client.length > 1 ? [width * .66, width * .34] : [width];
    font(10, true, navy);
    const clientLines = client.map(([, value], i) => pdf.splitTextToSize(value, clientWidths[i] - 10));
    const clientHeight = 23 + (Math.max(...clientLines.map((lines) => lines.length)) - 1) * 4.2;
    function panel(title, height) {
      pdf.setFillColor('#f0f4f8');
      pdf.setDrawColor(rule);
      pdf.roundedRect(margin, y, width, height, 2, 2, 'S');
      pdf.rect(margin + .3, y + .3, width - .6, 8, 'F');
      font(10, true, navy);
      pdf.text(title.toLocaleUpperCase('pt-BR'), margin + 4, y + 5.5);
    }
    panel(text('.proposal-document-client h3'), clientHeight);
    client.forEach(([label], i) => {
      const x = margin + 4 + (i ? clientWidths[0] : 0);
      font(8, false, muted);
      pdf.text(label, x, y + 12.8);
      font(10, true, navy);
      pdf.text(clientLines[i], x, y + 18.3);
    });
    y += clientHeight + 5;

    paragraph(text('.proposal-document-vehicle h3').toLocaleUpperCase('pt-BR'), 13, true, navy);
    y += 2;
    const galleryTop = y;
    const album = article.querySelector('.proposal-album');
    const galleryWidth = photos.length || album ? 80 : 0;
    if (photos.length) {
      photoPanel(photos[0], margin, y, galleryWidth, 45);
      y += 45;
      const thumbs = photos.slice(1);
      if (thumbs.length) {
        const gap = 2;
        const thumb = (galleryWidth - gap) / 2;
        y += gap;
        thumbs.forEach((photo, index) => photoPanel(photo, margin + index * (thumb + gap), y, thumb, 19));
        y += 19;
      }
      y += 5;
      const caption = article.querySelector('.proposal-photo-caption');
      if (caption) paragraph(caption.textContent.trim(), 8, true, '#794500');
    }
    if (album) linkedText(album.textContent, album.href);
    const specX = galleryWidth ? margin + galleryWidth + 5 : margin;
    const labelWidth = 34;
    const galleryEnd = y;
    y = galleryTop;
    for (const [label, value] of rows('.proposal-vehicle-specs')) {
      font(10, false, navy);
      const lines = pdf.splitTextToSize(value, right - specX - labelWidth - 6);
      const height = Math.max(8, 3.7 * lines.length + 4);
      reserve(height);
      pdf.setFillColor('#f0f4f8');
      pdf.rect(specX, y, labelWidth, height, 'F');
      pdf.setDrawColor(rule);
      pdf.line(specX, y + height, right, y + height);
      font(9, true, navy);
      pdf.text(label, specX + 3, y + 5.2);
      font(10, false, navy);
      pdf.text(lines, specX + labelWidth + 3, y + 5.2);
      y += height;
    }
    y = Math.max(y, galleryEnd) + 5;

    const pricing = rows('.proposal-document-terms');
    const priceHeight = 17 + pricing.length * 7.5;
    reserve(priceHeight);
    pdf.setFillColor(navy);
    pdf.roundedRect(margin, y, width, priceHeight, 2.5, 2.5, 'F');
    font(12, true, '#ffffff');
    pdf.text(text('.proposal-document-terms h3').toLocaleUpperCase('pt-BR'), margin + 5, y + 8);
    font(9, false, '#e0ebf6');
    pdf.text(text('.proposal-document-terms > p'), right - 5, y + 8, { align: 'right' });
    y += 10;
    for (const [label, value, highlight] of pricing) {
      y += 7.5;
      pdf.setDrawColor('#52708a');
      pdf.line(margin + 5, y - 5.5, right - 5, y - 5.5);
      font(highlight ? 12 : 10, highlight, '#ffffff');
      pdf.text(label, margin + 5, y);
      font(highlight ? 16 : 10, true, highlight ? '#9fe4f5' : '#ffffff');
      pdf.text(value, right - 5, y, { align: 'right' });
    }
    y += 11;

    const payments = [...article.querySelectorAll('.proposal-payment-grid > section')];
    if (payments.length) {
      const columns = payments.map((section) => ({
        heading: section.querySelector('h4').textContent,
        rows: [...section.querySelectorAll('.summary > div')].map((row) => row.querySelector('dt').textContent + ': ' + row.querySelector('dd').textContent),
      }));
      const approval = text('.proposal-payment-grid p');
      const paymentHeight = 19 + Math.max(...columns.map((column) => column.rows.length)) * 4.8 + (approval ? 6 : 0);
      reserve(paymentHeight);
      panel(text('.proposal-document-payment h3'), paymentHeight);
      const cellWidth = width / columns.length;
      columns.forEach((column, index) => {
        const left = margin + 4 + index * cellWidth;
        font(10, true, navy);
        pdf.text(column.heading, left, y + 14);
        font(9, false, muted);
        column.rows.forEach((line, row) => pdf.text(line, left, y + 19 + row * 4.8));
      });
      if (approval) {
        font(8, false, muted);
        pdf.text(approval, margin + 4, y + paymentHeight - 3);
      }
      y += paymentHeight + 4;
    }
    const notes = text('.proposal-document-note p');
    if (notes) {
      y += 4;
      reserve(12);
      paragraph('Observações', 12, true, navy);
      paragraph(notes);
    }
    const credit = article.querySelector('.proposal-image-credit');
    if (credit && photos.length) {
      const links = [...credit.querySelectorAll('a')];
      const label = credit.cloneNode(true);
      for (const link of label.querySelectorAll('a')) link.remove();
      reserve(8 + links.length * 6);
      paragraph(label.textContent.trim().replace(/\s*·\s*$/, ''), 8);
      y += 3;
      for (const link of links) linkedText(link.textContent, link.href);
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
