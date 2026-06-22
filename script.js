/* =========================================================================
   PDF निर्माता — script.js
   पूरी तरह ऑफ़लाइन, बिना बैकएंड, सिर्फ़ localStorage पर आधारित ऐप्लिकेशन।
   ========================================================================= */

(() => {
  'use strict';

  /* ===================== 1. स्थिरांक (Constants) ===================== */
  const STORAGE_KEYS = {
    HISTORY: 'pdfNirmata_history',
    SETTINGS: 'pdfNirmata_settings',
    STATS: 'pdfNirmata_stats'
  };
  const AUTOSAVE_INTERVAL_MS = 10000;
  const TOAST_DURATION_MS = 3200;
  const AUTOSAVE_FLASH_MS = 2200;

  /* ===================== राज्य (State) ===================== */
  let historyData = [];
  let settings = { theme: 'light' };
  let stats = { totalPdfGenerated: 0, totalImagesConverted: 0 };
  let currentImages = []; // [{dataUrl, name}]
  let editingTextId = null;
  let editingImageId = null;
  let activeTab = 'text';
  let lastTextSnapshot = '';
  let lastImageSnapshot = '';
  let confirmCallback = null;
  let autosaveTimer = null;

  const dom = {};

  /* ===================== 2. DOM कैशिंग ===================== */
  function cacheDom() {
    const ids = [
      'headerSubtitle', 'quickThemeToggle', 'quickThemeIcon',
      // text tab
      'tab-text', 'textContent', 'textLiveStats', 'autosaveStatus',
      'textEditBadge', 'btnCancelTextEdit',
      'btnDownloadTextPdf', 'btnSaveText', 'btnPrintText', 'btnShareText', 'btnClearText',
      // image tab
      'tab-image', 'imageTitle', 'imageFileInput', 'imagePreviewGrid', 'imageEmptyState',
      'imageEditBadge', 'btnCancelImageEdit',
      'btnDownloadImagePdf', 'btnSaveImage', 'btnPrintImage', 'btnShareImage', 'btnClearImage',
      // history tab
      'tab-history', 'historySearch', 'btnClearAllHistory', 'historyList', 'historyEmptyState',
      // settings tab
      'tab-settings', 'themeSwitch',
      'statTotalDocs', 'statTotalPdfs', 'statTotalImages', 'statTotalWords', 'statTotalChars',
      'btnResetAllData',
      // shared
      'printArea', 'loadingOverlay', 'loadingText', 'toastContainer',
      'confirmModal', 'confirmModalTitle', 'confirmModalMessage', 'confirmModalCancel', 'confirmModalOk'
    ];
    ids.forEach(id => { dom[id] = document.getElementById(id); });
    dom.navButtons = Array.from(document.querySelectorAll('.nav-btn'));
    dom.tabPanels = Array.from(document.querySelectorAll('.tab-panel'));
  }

  /* ===================== 3. सहायक फ़ंक्शन (Utilities) ===================== */
  function generateId() {
    return 'doc_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 9);
  }

  function escapeHtml(str) {
    const div = document.createElement('div');
    div.textContent = str == null ? '' : String(str);
    return div.innerHTML;
  }

  function countWords(text) {
    const trimmed = (text || '').trim();
    if (!trimmed) return 0;
    return trimmed.split(/\s+/).length;
  }

  function countChars(text) {
    return (text || '').length;
  }

  function toHindiNumber(num) {
    try {
      return Number(num || 0).toLocaleString('hi-IN');
    } catch (e) {
      return String(num || 0);
    }
  }

  function getNowDisplay() {
    const now = new Date();
    const date = now.toLocaleDateString('hi-IN', { day: '2-digit', month: 'long', year: 'numeric' });
    const time = now.toLocaleTimeString('hi-IN', { hour: '2-digit', minute: '2-digit', hour12: true });
    return { date, time, epoch: now.getTime() };
  }

  function readFileAsDataUrl(file) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result);
      reader.onerror = () => reject(new Error('फ़ाइल पढ़ने में त्रुटि'));
      reader.readAsDataURL(file);
    });
  }

  function getImageDimensions(dataUrl) {
    return new Promise((resolve, reject) => {
      const img = new Image();
      img.onload = () => resolve({ width: img.naturalWidth, height: img.naturalHeight });
      img.onerror = () => reject(new Error('इमेज लोड करने में त्रुटि'));
      img.src = dataUrl;
    });
  }

  function detectImageFormat(dataUrl) {
    return dataUrl.indexOf('image/png') !== -1 ? 'PNG' : 'JPEG';
  }

  function sanitizeFilename(name) {
    return (name || 'दस्तावेज़').replace(/[\\/:*?"<>|]/g, '').trim() || 'दस्तावेज़';
  }

  /* ===================== 4. LocalStorage फ़ंक्शन ===================== */
  function loadHistory() {
    try {
      const raw = localStorage.getItem(STORAGE_KEYS.HISTORY);
      historyData = raw ? JSON.parse(raw) : [];
      if (!Array.isArray(historyData)) historyData = [];
    } catch (e) {
      console.error('इतिहास लोड करने में त्रुटि:', e);
      historyData = [];
    }
  }

  function saveHistory() {
    try {
      localStorage.setItem(STORAGE_KEYS.HISTORY, JSON.stringify(historyData));
      return true;
    } catch (e) {
      console.error('इतिहास सहेजने में त्रुटि:', e);
      showToast('स्टोरेज भर गया है — कुछ पुराने दस्तावेज़ हटाएं', 'warning');
      return false;
    }
  }

  function loadSettings() {
    try {
      const raw = localStorage.getItem(STORAGE_KEYS.SETTINGS);
      if (raw) {
        settings = Object.assign({ theme: 'light' }, JSON.parse(raw));
      } else {
        const prefersDark = window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches;
        settings = { theme: prefersDark ? 'dark' : 'light' };
      }
    } catch (e) {
      console.error('सेटिंग्स लोड करने में त्रुटि:', e);
      settings = { theme: 'light' };
    }
  }

  function saveSettings() {
    try {
      localStorage.setItem(STORAGE_KEYS.SETTINGS, JSON.stringify(settings));
    } catch (e) {
      console.error('सेटिंग्स सहेजने में त्रुटि:', e);
    }
  }

  function loadStats() {
    try {
      const raw = localStorage.getItem(STORAGE_KEYS.STATS);
      stats = raw ? Object.assign({ totalPdfGenerated: 0, totalImagesConverted: 0 }, JSON.parse(raw)) : { totalPdfGenerated: 0, totalImagesConverted: 0 };
    } catch (e) {
      console.error('आंकड़े लोड करने में त्रुटि:', e);
      stats = { totalPdfGenerated: 0, totalImagesConverted: 0 };
    }
  }

  function saveStats() {
    try {
      localStorage.setItem(STORAGE_KEYS.STATS, JSON.stringify(stats));
    } catch (e) {
      console.error('आंकड़े सहेजने में त्रुटि:', e);
    }
  }

  /* ===================== 5. टोस्ट नोटिफिकेशन ===================== */
  function showToast(message, type) {
    if (!dom.toastContainer) return;
    const icons = { success: '✅', warning: '⚠️', info: 'ℹ️', error: '⚠️' };
    const toast = document.createElement('div');
    toast.className = 'toast toast--' + (type || 'info');
    toast.innerHTML = '<span class="toast__icon" aria-hidden="true">' + (icons[type] || icons.info) + '</span><span class="toast__text">' + escapeHtml(message) + '</span>';
    dom.toastContainer.appendChild(toast);
    requestAnimationFrame(() => toast.classList.add('is-visible'));
    setTimeout(() => {
      toast.classList.remove('is-visible');
      toast.classList.add('is-leaving');
      setTimeout(() => toast.remove(), 300);
    }, TOAST_DURATION_MS);
  }

  /* ===================== 6. लोडिंग ओवरले ===================== */
  function showLoading(text) {
    if (!dom.loadingOverlay) return;
    dom.loadingText.textContent = text || 'लोड हो रहा है...';
    dom.loadingOverlay.classList.remove('hidden');
  }

  function hideLoading() {
    if (!dom.loadingOverlay) return;
    dom.loadingOverlay.classList.add('hidden');
  }

  /* ===================== 7. पुष्टि मोडल (Confirm Modal) ===================== */
  function showConfirm(title, message, onConfirm) {
    dom.confirmModalTitle.textContent = title || 'पुष्टि करें';
    dom.confirmModalMessage.textContent = message || '';
    confirmCallback = onConfirm;
    dom.confirmModal.classList.remove('hidden');
  }

  function hideConfirm() {
    dom.confirmModal.classList.add('hidden');
    confirmCallback = null;
  }

  /* ===================== 8. टैब स्विचिंग ===================== */
  const TAB_SUBTITLES = {
    text: 'टेक्स्ट और इमेज से PDF बनाएं',
    image: 'इमेज को PDF में बदलें',
    history: 'पुराने दस्तावेज़ देखें और प्रबंधित करें',
    settings: 'थीम, आंकड़े और डेटा प्रबंधन'
  };

  function switchTab(tabName) {
    activeTab = tabName;
    dom.tabPanels.forEach(panel => {
      panel.classList.toggle('is-active', panel.id === 'tab-' + tabName);
    });
    dom.navButtons.forEach(btn => {
      btn.classList.toggle('is-active', btn.dataset.tab === tabName);
    });
    if (dom.headerSubtitle) dom.headerSubtitle.textContent = TAB_SUBTITLES[tabName] || '';
    if (tabName === 'history') renderHistory();
    if (tabName === 'settings') updateStatsDisplay();
  }

  /* ===================== 9. थीम (Theme) ===================== */
  function applyTheme(theme) {
    document.documentElement.setAttribute('data-theme', theme);
    if (dom.themeSwitch) dom.themeSwitch.checked = theme === 'dark';
    if (dom.quickThemeIcon) dom.quickThemeIcon.textContent = theme === 'dark' ? '☀️' : '🌙';
    settings.theme = theme;
    saveSettings();
  }

  function toggleTheme() {
    applyTheme(settings.theme === 'dark' ? 'light' : 'dark');
  }

  /* ===================== 10. दस्तावेज़ सहेजना (Upsert) ===================== */
  function flashAutosaveStatus() {
    if (!dom.autosaveStatus) return;
    dom.autosaveStatus.textContent = 'स्वतः सहेजा गया';
    dom.autosaveStatus.classList.add('is-visible');
    clearTimeout(flashAutosaveStatus._t);
    flashAutosaveStatus._t = setTimeout(() => {
      dom.autosaveStatus.classList.remove('is-visible');
    }, AUTOSAVE_FLASH_MS);
  }

  function upsertDocument(opts) {
    const { type, title, content, images, existingId, silent } = opts;
    const now = getNowDisplay();
    let doc;
    const idx = existingId ? historyData.findIndex(d => d.id === existingId) : -1;

    let finalTitle = (title || '').trim();
    if (!finalTitle) {
      finalTitle = (type === 'text' ? 'टेक्स्ट दस्तावेज़ — ' : 'इमेज दस्तावेज़ — ') + now.date;
    }

    if (idx !== -1) {
      doc = historyData[idx];
      doc.title = finalTitle;
      doc.content = content || '';
      doc.images = images || [];
      doc.modifiedDate = now.date;
      doc.modifiedTime = now.time;
      doc.modifiedAt = now.epoch;
    } else {
      doc = {
        id: generateId(),
        type,
        title: finalTitle,
        content: content || '',
        images: images || [],
        createdDate: now.date,
        createdTime: now.time,
        createdAt: now.epoch,
        modifiedDate: now.date,
        modifiedTime: now.time,
        modifiedAt: now.epoch
      };
      historyData.unshift(doc);
    }

    saveHistory();

    if (silent) {
      flashAutosaveStatus();
    } else {
      showToast('दस्तावेज़ सहेजा गया', 'success');
    }
    return doc.id;
  }

  /* ===================== 11. हिंदी फ़ॉन्ट + टेक्स्ट PDF ===================== */
  function registerHindiFont(doc) {
    try {
      doc.addFileToVFS('NotoSansDevanagari-Regular.ttf', NotoDevanagariRegular);
      doc.addFont('NotoSansDevanagari-Regular.ttf', 'NotoDevanagari', 'normal');
      doc.addFileToVFS('NotoSansDevanagari-Bold.ttf', NotoDevanagariBold);
      doc.addFont('NotoSansDevanagari-Bold.ttf', 'NotoDevanagari', 'bold');
      doc.setFont('NotoDevanagari', 'normal');
    } catch (e) {
      console.error('फ़ॉन्ट रजिस्टर करने में त्रुटि:', e);
    }
  }

  function generateTextPDF(title, content) {
    const { jsPDF } = window.jspdf;
    const doc = new jsPDF({ unit: 'pt', format: 'a4' });
    registerHindiFont(doc);

    const pageWidth = doc.internal.pageSize.getWidth();
    const pageHeight = doc.internal.pageSize.getHeight();
    const margin = 46;
    const maxWidth = pageWidth - margin * 2;
    let y = margin + 14;

    // jsPDF v2.5.1 quirk: normal font only renders correctly after bold has been
    // used in at least one doc.text() call. Render an invisible 1pt space to prime it.
    doc.setFont('NotoDevanagari', 'bold');
    doc.setFontSize(1);
    doc.setTextColor(255, 255, 255);
    doc.text(' ', margin, margin);

    // Reset to visible black text
    doc.setTextColor(0, 0, 0);
    doc.setFontSize(17);

    const trimmedTitle = (title || '').trim();
    if (trimmedTitle) {
      const titleLines = doc.splitTextToSize(trimmedTitle, maxWidth);
      titleLines.forEach(line => {
        doc.text(line, margin, y);
        y += 22;
      });
      y += 4;
      doc.setDrawColor(180, 180, 180);
      doc.line(margin, y, pageWidth - margin, y);
      y += 22;
    }

    // मुख्य सामग्री
    doc.setFont('NotoDevanagari', 'normal');
    doc.setFontSize(12);
    const lineHeight = 18;
    const paragraphs = (content || '').split('\n');

    paragraphs.forEach(paragraph => {
      if (paragraph.length) {
        const lines = doc.splitTextToSize(paragraph, maxWidth);
        lines.forEach(line => {
          if (y > pageHeight - margin) { doc.addPage(); y = margin; }
          if (line) doc.text(String(line), margin, y);
          y += lineHeight;
        });
      } else {
        y += lineHeight;
      }
    });

    return doc;
  }

  /* ===================== 12. इमेज PDF जनरेशन ===================== */
  async function generateImagePDF(imagesArr) {
    const { jsPDF } = window.jspdf;
    const doc = new jsPDF({ unit: 'pt', format: 'a4' });
    const margin = 28;
    const pageWidth = doc.internal.pageSize.getWidth();
    const pageHeight = doc.internal.pageSize.getHeight();
    const maxW = pageWidth - margin * 2;
    const maxH = pageHeight - margin * 2;

    for (let i = 0; i < imagesArr.length; i++) {
      const dataUrl = imagesArr[i].dataUrl;
      const dims = await getImageDimensions(dataUrl);
      const format = detectImageFormat(dataUrl);

      let w = dims.width;
      let h = dims.height;
      const scale = Math.min(maxW / w, maxH / h, 1);
      w = w * scale;
      h = h * scale;
      const x = margin + (maxW - w) / 2;
      const y = margin + (maxH - h) / 2;

      if (i > 0) doc.addPage();
      doc.addImage(dataUrl, format, x, y, w, h);
    }
    return doc;
  }

  /* ===================== 13. PDF डाउनलोड ===================== */
  function downloadDoc(doc, filename) {
    const safe = sanitizeFilename(filename);
    doc.save(safe + '.pdf');
  }

  /* ===================== 14. टेक्स्ट टैब हैंडलर ===================== */
  function updateTextLiveStats() {
    const text = dom.textContent.value;
    const words = countWords(text);
    const chars = countChars(text);
    dom.textLiveStats.textContent = 'शब्द: ' + toHindiNumber(words) + '  ·  अक्षर: ' + toHindiNumber(chars);
  }

  function setTextEditMode(isEditing) {
    dom.textEditBadge.classList.toggle('hidden', !isEditing);
  }

  function clearTextEditor() {
    // title field removed
    dom.textContent.value = '';
    editingTextId = null;
    lastTextSnapshot = '';
    setTextEditMode(false);
    updateTextLiveStats();
  }

  function handleDownloadTextPdf() {
    const title = '';
    const content = dom.textContent.value;
    if (!content.trim()) {
      showToast('कृपया पहले कुछ टेक्स्ट लिखें', 'warning');
      return;
    }
    showLoading('PDF बनाई जा रही है...');
    setTimeout(() => {
      try {
        const pdfDoc = generateTextPDF(title, content);
        downloadDoc(pdfDoc, title || 'टेक्स्ट-दस्तावेज़');
        editingTextId = upsertDocument({
          type: 'text', title, content, existingId: editingTextId, silent: true
        });
        lastTextSnapshot = title + '||' + content;
        setTextEditMode(true);
        stats.totalPdfGenerated += 1;
        saveStats();
        updateStatsDisplay();
        showToast('PDF सफलतापूर्वक डाउनलोड हुई', 'success');
      } catch (e) {
        console.error('PDF बनाने में त्रुटि:', e);
        showToast('PDF बनाने में त्रुटि हुई', 'error');
      } finally {
        hideLoading();
      }
    }, 50);
  }

  function handleSaveText() {
    const title = '';
    const content = dom.textContent.value;
    if (!content.trim() && !title) {
      showToast('सहेजने के लिए कुछ लिखें', 'warning');
      return;
    }
    editingTextId = upsertDocument({ type: 'text', title, content, existingId: editingTextId, silent: false });
    lastTextSnapshot = title + '||' + content;
    setTextEditMode(true);
  }

  function handlePrintText() {
    const title = '';
    const content = dom.textContent.value;
    if (!content.trim()) {
      showToast('प्रिंट करने के लिए कुछ टेक्स्ट लिखें', 'warning');
      return;
    }
    const titleHtml = title ? '<h1>' + escapeHtml(title) + '</h1>' : '';
    dom.printArea.innerHTML =
      titleHtml +
      '<div class="print-text-body">' + escapeHtml(content).replace(/\n/g, '<br>') + '</div>';
    window.print();
  }

  function fallbackCopyToClipboard(text) {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text)
        .then(() => showToast('क्लिपबोर्ड पर कॉपी हो गया', 'success'))
        .catch(() => legacyCopy(text));
    } else {
      legacyCopy(text);
    }
  }

  function legacyCopy(text) {
    try {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      document.body.removeChild(ta);
      showToast('क्लिपबोर्ड पर कॉपी हो गया', 'success');
    } catch (e) {
      console.error('कॉपी करने में त्रुटि:', e);
      showToast('कॉपी करने में त्रुटि हुई', 'error');
    }
  }

  function handleShareText() {
    const title = '';
    const content = dom.textContent.value;
    if (!content.trim()) {
      showToast('शेयर करने के लिए कुछ टेक्स्ट लिखें', 'warning');
      return;
    }
    if (navigator.share) {
      navigator.share({ title, text: content })
        .then(() => showToast('सफलतापूर्वक शेयर किया गया', 'success'))
        .catch(err => {
          if (err.name !== 'AbortError') fallbackCopyToClipboard(content);
        });
    } else {
      fallbackCopyToClipboard(content);
    }
  }

  function handleClearText() {
    const hasContent = '' || dom.textContent.value.trim();
    if (hasContent) {
      showConfirm('साफ़ करें?', 'क्या आप वाकई टेक्स्ट एडिटर खाली करना चाहते हैं?', () => {
        clearTextEditor();
        showToast('साफ़ कर दिया गया', 'success');
      });
    } else {
      clearTextEditor();
    }
  }

  /* ===================== 15. इमेज टैब हैंडलर ===================== */
  function renderImagePreview() {
    const grid = dom.imagePreviewGrid;
    grid.innerHTML = '';
    dom.imageEmptyState.classList.toggle('hidden', currentImages.length > 0);

    currentImages.forEach((img, index) => {
      const item = document.createElement('div');
      item.className = 'image-preview-item';
      item.innerHTML =
        '<span class="page-badge">पेज ' + toHindiNumber(index + 1) + '</span>' +
        '<img src="' + img.dataUrl + '" alt="' + escapeHtml(img.name || 'इमेज') + '">' +
        '<div class="item-controls">' +
          '<button type="button" data-action="up" data-index="' + index + '" aria-label="ऊपर ले जाएं" ' + (index === 0 ? 'disabled' : '') + '>⬆️</button>' +
          '<button type="button" data-action="remove" data-index="' + index + '" aria-label="हटाएं">🗑️</button>' +
          '<button type="button" data-action="down" data-index="' + index + '" aria-label="नीचे ले जाएं" ' + (index === currentImages.length - 1 ? 'disabled' : '') + '>⬇️</button>' +
        '</div>';
      grid.appendChild(item);
    });
  }

  function handleImagePreviewClick(e) {
    const btn = e.target.closest('button[data-action]');
    if (!btn) return;
    const action = btn.dataset.action;
    const index = parseInt(btn.dataset.index, 10);

    if (action === 'remove') {
      currentImages.splice(index, 1);
      renderImagePreview();
    } else if (action === 'up' && index > 0) {
      [currentImages[index - 1], currentImages[index]] = [currentImages[index], currentImages[index - 1]];
      renderImagePreview();
    } else if (action === 'down' && index < currentImages.length - 1) {
      [currentImages[index + 1], currentImages[index]] = [currentImages[index], currentImages[index + 1]];
      renderImagePreview();
    }
  }

  async function handleImageFileInput(e) {
    const files = Array.from(e.target.files || []);
    const validTypes = ['image/png', 'image/jpeg', 'image/jpg'];
    let invalidCount = 0;

    for (const file of files) {
      if (!validTypes.includes(file.type)) {
        invalidCount++;
        continue;
      }
      try {
        const dataUrl = await readFileAsDataUrl(file);
        currentImages.push({ dataUrl, name: file.name });
      } catch (err) {
        console.error('इमेज पढ़ने में त्रुटि:', err);
        showToast('इमेज पढ़ने में त्रुटि हुई', 'error');
      }
    }

    if (invalidCount > 0) {
      showToast(invalidCount + ' फ़ाइल समर्थित नहीं हैं (केवल JPG, JPEG, PNG)', 'warning');
    }
    renderImagePreview();
    e.target.value = '';
  }

  function setImageEditMode(isEditing) {
    dom.imageEditBadge.classList.toggle('hidden', !isEditing);
  }

  function clearImageEditor() {
    dom.imageTitle.value = '';
    currentImages = [];
    editingImageId = null;
    lastImageSnapshot = '';
    setImageEditMode(false);
    renderImagePreview();
  }

  async function handleDownloadImagePdf() {
    const title = dom.imageTitle.value.trim();
    if (currentImages.length === 0) {
      showToast('कृपया पहले इमेज चुनें', 'warning');
      return;
    }
    showLoading('PDF बनाई जा रही है...');
    try {
      const pdfDoc = await generateImagePDF(currentImages);
      downloadDoc(pdfDoc, title || 'इमेज-दस्तावेज़');
      editingImageId = upsertDocument({
        type: 'image', title, images: currentImages, existingId: editingImageId, silent: true
      });
      lastImageSnapshot = title + '||' + JSON.stringify(currentImages.map(i => i.dataUrl));
      setImageEditMode(true);
      stats.totalPdfGenerated += 1;
      stats.totalImagesConverted += currentImages.length;
      saveStats();
      updateStatsDisplay();
      showToast('PDF सफलतापूर्वक डाउनलोड हुई', 'success');
    } catch (e) {
      console.error('PDF बनाने में त्रुटि:', e);
      showToast('PDF बनाने में त्रुटि हुई', 'error');
    } finally {
      hideLoading();
    }
  }

  function handleSaveImage() {
    const title = dom.imageTitle.value.trim();
    if (currentImages.length === 0 && !title) {
      showToast('सहेजने के लिए कम से कम एक इमेज चुनें', 'warning');
      return;
    }
    editingImageId = upsertDocument({ type: 'image', title, images: currentImages, existingId: editingImageId, silent: false });
    lastImageSnapshot = title + '||' + JSON.stringify(currentImages.map(i => i.dataUrl));
    setImageEditMode(true);
  }

  function handlePrintImage() {
    if (currentImages.length === 0) {
      showToast('प्रिंट करने के लिए इमेज चुनें', 'warning');
      return;
    }
    const title = dom.imageTitle.value.trim();
    let html = title ? '<h1>' + escapeHtml(title) + '</h1>' : '';
    currentImages.forEach((img, i) => {
      html += '<div class="print-img-page"><img src="' + img.dataUrl + '" alt="इमेज ' + (i + 1) + '"></div>';
    });
    dom.printArea.innerHTML = html;
    window.print();
  }

  function handleShareImage() {
    const title = dom.imageTitle.value.trim() || 'इमेज दस्तावेज़';
    if (currentImages.length === 0) {
      showToast('शेयर करने के लिए इमेज चुनें', 'warning');
      return;
    }
    if (navigator.share && navigator.canShare) {
      try {
        const files = currentImages.map((img, i) => {
          const arr = img.dataUrl.split(',');
          const mimeMatch = arr[0].match(/:(.*?);/);
          const mime = mimeMatch ? mimeMatch[1] : 'image/png';
          const bstr = atob(arr[1]);
          let n = bstr.length;
          const u8arr = new Uint8Array(n);
          while (n--) u8arr[n] = bstr.charCodeAt(n);
          return new File([u8arr], 'image-' + (i + 1) + '.png', { type: mime });
        });
        if (navigator.canShare({ files })) {
          navigator.share({ title, files })
            .then(() => showToast('सफलतापूर्वक शेयर किया गया', 'success'))
            .catch(err => {
              if (err.name !== 'AbortError') fallbackCopyToClipboard(title + ' — ' + currentImages.length + ' इमेज शामिल हैं');
            });
          return;
        }
      } catch (e) {
        console.error('शेयर करने में त्रुटि:', e);
      }
    }
    fallbackCopyToClipboard(title + ' — ' + currentImages.length + ' इमेज शामिल हैं');
  }

  function handleClearImage() {
    const hasContent = dom.imageTitle.value.trim() || currentImages.length > 0;
    if (hasContent) {
      showConfirm('साफ़ करें?', 'क्या आप वाकई सभी चयनित इमेज हटाना चाहते हैं?', () => {
        clearImageEditor();
        showToast('साफ़ कर दिया गया', 'success');
      });
    } else {
      clearImageEditor();
    }
  }

  /* ===================== 16. इतिहास टैब ===================== */
  function getFilteredSortedHistory() {
    const query = (dom.historySearch.value || '').trim().toLowerCase();
    let list = historyData.slice();
    if (query) {
      list = list.filter(doc =>
        (doc.title || '').toLowerCase().includes(query) ||
        (doc.content || '').toLowerCase().includes(query)
      );
    }
    list.sort((a, b) => b.modifiedAt - a.modifiedAt);
    return list;
  }

  function buildPreviewText(doc) {
    if (doc.type === 'image') {
      return (doc.images || []).length + ' इमेज शामिल हैं';
    }
    const text = (doc.content || '').trim();
    if (!text) return 'कोई सामग्री नहीं';
    return text.length > 110 ? text.slice(0, 110) + '…' : text;
  }

  function renderHistory() {
    const list = getFilteredSortedHistory();
    dom.historyList.innerHTML = '';

    if (list.length === 0) {
      dom.historyEmptyState.classList.remove('hidden');
      const query = dom.historySearch.value.trim();
      dom.historyEmptyState.innerHTML = query
        ? '<span class="empty-state-icon" aria-hidden="true">🔍</span>आपकी खोज से मेल खाता कोई दस्तावेज़ नहीं मिला।'
        : '<span class="empty-state-icon" aria-hidden="true">🗂️</span>कोई इतिहास उपलब्ध नहीं है। अपना पहला दस्तावेज़ बनाएं!';
      return;
    }
    dom.historyEmptyState.classList.add('hidden');

    // तारीख़ के अनुसार समूहीकरण
    const groups = {};
    const order = [];
    list.forEach(doc => {
      const key = doc.modifiedDate;
      if (!groups[key]) { groups[key] = []; order.push(key); }
      groups[key].push(doc);
    });

    order.forEach(dateKey => {
      const groupDiv = document.createElement('div');
      groupDiv.className = 'history-date-group';
      const heading = document.createElement('h3');
      heading.textContent = dateKey;
      groupDiv.appendChild(heading);

      groups[dateKey].forEach(doc => {
        const card = document.createElement('div');
        card.className = 'history-item';
        card.innerHTML =
          '<div class="history-item__top">' +
            '<span class="type-badge type-badge--' + doc.type + '">' + (doc.type === 'text' ? '📝 टेक्स्ट' : '🖼️ इमेज') + '</span>' +
            '<span class="history-item__meta">बना: ' + escapeHtml(doc.createdTime) + ' · संपादित: ' + escapeHtml(doc.modifiedTime) + '</span>' +
          '</div>' +
          '<h4 class="history-item__title">' + escapeHtml(doc.title) + '</h4>' +
          '<p class="history-item__preview">' + escapeHtml(buildPreviewText(doc)) + '</p>' +
          '<div class="history-item__actions">' +
            '<button type="button" data-action="edit" data-id="' + doc.id + '" class="btn btn-secondary btn-sm">✏️ एडिट करें</button>' +
            '<button type="button" data-action="download" data-id="' + doc.id + '" class="btn btn-secondary btn-sm">⬇️ डाउनलोड</button>' +
            '<button type="button" data-action="delete" data-id="' + doc.id + '" class="btn btn-danger-outline btn-sm">🗑️ हटाएं</button>' +
          '</div>';
        groupDiv.appendChild(card);
      });

      dom.historyList.appendChild(groupDiv);
    });
  }

  function handleHistoryListClick(e) {
    const btn = e.target.closest('button[data-action]');
    if (!btn) return;
    const action = btn.dataset.action;
    const id = btn.dataset.id;

    if (action === 'edit') editHistoryItem(id);
    else if (action === 'download') redownloadHistoryItem(id);
    else if (action === 'delete') deleteHistoryItem(id);
  }

  function editHistoryItem(id) {
    const doc = historyData.find(d => d.id === id);
    if (!doc) return;

    if (doc.type === 'text') {
      // title field removed
      dom.textContent.value = doc.content;
      editingTextId = doc.id;
      lastTextSnapshot = doc.title + '||' + doc.content;
      setTextEditMode(true);
      updateTextLiveStats();
      switchTab('text');
      dom.navButtons.forEach(b => b.classList.toggle('is-active', b.dataset.tab === 'text'));
    } else {
      dom.imageTitle.value = doc.title;
      currentImages = (doc.images || []).map(img => ({ dataUrl: img.dataUrl, name: img.name }));
      editingImageId = doc.id;
      lastImageSnapshot = doc.title + '||' + JSON.stringify(currentImages.map(i => i.dataUrl));
      setImageEditMode(true);
      renderImagePreview();
      switchTab('image');
      dom.navButtons.forEach(b => b.classList.toggle('is-active', b.dataset.tab === 'image'));
    }
    showToast('दस्तावेज़ एडिटर में खोला गया', 'info');
  }

  async function redownloadHistoryItem(id) {
    const doc = historyData.find(d => d.id === id);
    if (!doc) return;
    showLoading('PDF तैयार की जा रही है...');
    try {
      let pdfDoc;
      if (doc.type === 'text') {
        pdfDoc = generateTextPDF(doc.title, doc.content);
      } else {
        pdfDoc = await generateImagePDF(doc.images || []);
      }
      downloadDoc(pdfDoc, doc.title);
      stats.totalPdfGenerated += 1;
      if (doc.type === 'image') stats.totalImagesConverted += (doc.images || []).length;
      saveStats();
      updateStatsDisplay();
      showToast('PDF फिर से डाउनलोड हुई', 'success');
    } catch (e) {
      console.error('PDF दोबारा बनाने में त्रुटि:', e);
      showToast('PDF बनाने में त्रुटि हुई', 'error');
    } finally {
      hideLoading();
    }
  }

  function deleteHistoryItem(id) {
    showConfirm('दस्तावेज़ हटाएं?', 'क्या आप वाकई इस दस्तावेज़ को हमेशा के लिए हटाना चाहते हैं?', () => {
      historyData = historyData.filter(d => d.id !== id);
      saveHistory();
      if (editingTextId === id) clearTextEditor();
      if (editingImageId === id) clearImageEditor();
      renderHistory();
      updateStatsDisplay();
      showToast('दस्तावेज़ हटा दिया गया', 'success');
    });
  }

  function handleClearAllHistory() {
    if (historyData.length === 0) {
      showToast('इतिहास पहले से ही खाली है', 'info');
      return;
    }
    showConfirm('सभी इतिहास साफ़ करें?', 'यह सभी सहेजे गए दस्तावेज़ हमेशा के लिए हटा देगा। यह क्रिया वापस नहीं ली जा सकती।', () => {
      historyData = [];
      saveHistory();
      clearTextEditor();
      clearImageEditor();
      renderHistory();
      updateStatsDisplay();
      showToast('सभी इतिहास साफ़ कर दिया गया', 'success');
    });
  }

  /* ===================== 17. आंकड़े (Statistics) ===================== */
  function updateStatsDisplay() {
    const totalDocs = historyData.length;
    const totalWords = historyData
      .filter(d => d.type === 'text')
      .reduce((sum, d) => sum + countWords(d.content), 0);
    const totalChars = historyData
      .filter(d => d.type === 'text')
      .reduce((sum, d) => sum + countChars(d.content), 0);

    dom.statTotalDocs.textContent = toHindiNumber(totalDocs);
    dom.statTotalPdfs.textContent = toHindiNumber(stats.totalPdfGenerated);
    dom.statTotalImages.textContent = toHindiNumber(stats.totalImagesConverted);
    dom.statTotalWords.textContent = toHindiNumber(totalWords);
    dom.statTotalChars.textContent = toHindiNumber(totalChars);
  }

  /* ===================== 18. डेटा रीसेट ===================== */
  function handleResetAllData() {
    showConfirm('सभी डेटा हटाएं?', 'यह सारा इतिहास, सेटिंग्स और आंकड़े हमेशा के लिए मिटा देगा। यह क्रिया वापस नहीं ली जा सकती।', () => {
      localStorage.removeItem(STORAGE_KEYS.HISTORY);
      localStorage.removeItem(STORAGE_KEYS.SETTINGS);
      localStorage.removeItem(STORAGE_KEYS.STATS);
      historyData = [];
      stats = { totalPdfGenerated: 0, totalImagesConverted: 0 };
      settings = { theme: 'light' };
      clearTextEditor();
      clearImageEditor();
      applyTheme('light');
      renderHistory();
      updateStatsDisplay();
      showToast('सभी डेटा हटा दिया गया', 'success');
    });
  }

  /* ===================== 19. ऑटो-सेव ===================== */
  function runAutosaveCycle() {
    if (activeTab === 'text') {
      const title = '';
      const content = dom.textContent.value;
      const snapshot = title + '||' + content;
      if (snapshot !== lastTextSnapshot && (title || content.trim())) {
        editingTextId = upsertDocument({ type: 'text', title, content, existingId: editingTextId, silent: true });
        lastTextSnapshot = snapshot;
        setTextEditMode(true);
      }
    } else if (activeTab === 'image') {
      const title = dom.imageTitle.value.trim();
      const snapshot = title + '||' + JSON.stringify(currentImages.map(i => i.dataUrl));
      if (snapshot !== lastImageSnapshot && (title || currentImages.length > 0)) {
        editingImageId = upsertDocument({ type: 'image', title, images: currentImages, existingId: editingImageId, silent: true });
        lastImageSnapshot = snapshot;
        setImageEditMode(true);
      }
    }
  }

  /* ===================== 20. कीबोर्ड शॉर्टकट ===================== */
  function handleKeyboardShortcuts(e) {
    const ctrlOrCmd = e.ctrlKey || e.metaKey;
    if (!ctrlOrCmd) return;
    const key = e.key.toLowerCase();

    if (key === 's') {
      e.preventDefault();
      if (activeTab === 'text') handleSaveText();
      else if (activeTab === 'image') handleSaveImage();
    } else if (key === 'p') {
      e.preventDefault();
      if (activeTab === 'text') handlePrintText();
      else if (activeTab === 'image') handlePrintImage();
      else showToast('प्रिंट करने के लिए टेक्स्ट या इमेज टैब पर जाएं', 'info');
    } else if (key === 'd') {
      e.preventDefault();
      if (activeTab === 'text') handleDownloadTextPdf();
      else if (activeTab === 'image') handleDownloadImagePdf();
      else showToast('डाउनलोड करने के लिए टेक्स्ट या इमेज टैब पर जाएं', 'info');
    }
  }

  /* ===================== 21. इवेंट लिसनर अटैच करें ===================== */
  function attachEventListeners() {
    // नेविगेशन
    dom.navButtons.forEach(btn => {
      btn.addEventListener('click', () => switchTab(btn.dataset.tab));
    });

    // थीम
    dom.quickThemeToggle.addEventListener('click', toggleTheme);
    dom.themeSwitch.addEventListener('change', () => applyTheme(dom.themeSwitch.checked ? 'dark' : 'light'));

    // टेक्स्ट टैब
    dom.textContent.addEventListener('input', updateTextLiveStats);
    dom.btnDownloadTextPdf.addEventListener('click', handleDownloadTextPdf);
    dom.btnSaveText.addEventListener('click', handleSaveText);
    dom.btnPrintText.addEventListener('click', handlePrintText);
    dom.btnShareText.addEventListener('click', handleShareText);
    dom.btnClearText.addEventListener('click', handleClearText);
    dom.btnCancelTextEdit.addEventListener('click', () => {
      clearTextEditor();
      showToast('नया दस्तावेज़ शुरू किया गया', 'info');
    });

    // इमेज टैब
    dom.imageFileInput.addEventListener('change', handleImageFileInput);
    dom.imagePreviewGrid.addEventListener('click', handleImagePreviewClick);
    dom.btnDownloadImagePdf.addEventListener('click', handleDownloadImagePdf);
    dom.btnSaveImage.addEventListener('click', handleSaveImage);
    dom.btnPrintImage.addEventListener('click', handlePrintImage);
    dom.btnShareImage.addEventListener('click', handleShareImage);
    dom.btnClearImage.addEventListener('click', handleClearImage);
    dom.btnCancelImageEdit.addEventListener('click', () => {
      clearImageEditor();
      showToast('नया दस्तावेज़ शुरू किया गया', 'info');
    });

    // इतिहास टैब
    dom.historySearch.addEventListener('input', renderHistory);
    dom.historyList.addEventListener('click', handleHistoryListClick);
    dom.btnClearAllHistory.addEventListener('click', handleClearAllHistory);

    // सेटिंग्स टैब
    dom.btnResetAllData.addEventListener('click', handleResetAllData);

    // पुष्टि मोडल
    dom.confirmModalCancel.addEventListener('click', hideConfirm);
    dom.confirmModalOk.addEventListener('click', () => {
      const cb = confirmCallback;
      hideConfirm();
      if (typeof cb === 'function') cb();
    });
    dom.confirmModal.addEventListener('click', (e) => {
      if (e.target === dom.confirmModal) hideConfirm();
    });

    // कीबोर्ड शॉर्टकट
    document.addEventListener('keydown', handleKeyboardShortcuts);

    // ऑटो-सेव
    autosaveTimer = setInterval(runAutosaveCycle, AUTOSAVE_INTERVAL_MS);
    window.addEventListener('beforeunload', runAutosaveCycle);
  }

  /* ===================== इनिशियलाइज़ेशन ===================== */
  function init() {
    cacheDom();
    loadSettings();
    loadHistory();
    loadStats();
    applyTheme(settings.theme);
    attachEventListeners();
    updateTextLiveStats();
    renderImagePreview();
    updateStatsDisplay();
    switchTab('text');
  }

  document.addEventListener('DOMContentLoaded', init);
})();