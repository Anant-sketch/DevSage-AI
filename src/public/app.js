(function () {
  const themeToggle = document.getElementById('themeToggle');
  const hljsThemeLink = document.getElementById('hljsThemeLink');

  const stageIndexing = document.getElementById('stageIndexing');
  const stageRetrieving = document.getElementById('stageRetrieving');
  const stageAnalyzing = document.getElementById('stageAnalyzing');

  const uploadForm = document.getElementById('uploadForm');
  const uploadBtn = document.getElementById('uploadBtn');
  const uploadStatus = document.getElementById('uploadStatus');
  const repoSelect = document.getElementById('repoSelect');
  const deleteRepoBtn = document.getElementById('deleteRepoBtn');
  const repoStats = document.getElementById('repoStats');
  const fileTree = document.getElementById('fileTree');
  const historyList = document.getElementById('historyList');

  const investigateForm = document.getElementById('investigateForm');
  const investigateBtn = document.getElementById('investigateBtn');
  const investigateStatus = document.getElementById('investigateStatus');
  const streamPreview = document.getElementById('streamPreview');

  const resultsSection = document.getElementById('resultsSection');
  const supportBadge = document.getElementById('supportBadge');
  const confidenceBadge = document.getElementById('confidenceBadge');
  const exportMdBtn = document.getElementById('exportMdBtn');
  const rootCauseText = document.getElementById('rootCauseText');
  const evidenceList = document.getElementById('evidenceList');
  const diffFallbackNote = document.getElementById('diffFallbackNote');
  const diffBlock = document.getElementById('diffBlock');
  const copyDiffBtn = document.getElementById('copyDiffBtn');
  const downloadPatchBtn = document.getElementById('downloadPatchBtn');
  const checkList = document.getElementById('checkList');
  const verificationSummary = document.getElementById('verificationSummary');
  const retrievedChunksBody = document.getElementById('retrievedChunksBody');

  const feedbackSection = document.getElementById('feedbackSection');
  const thumbUpBtn = document.getElementById('thumbUpBtn');
  const thumbDownBtn = document.getElementById('thumbDownBtn');
  const feedbackComment = document.getElementById('feedbackComment');
  const saveFeedbackBtn = document.getElementById('saveFeedbackBtn');
  const feedbackStatus = document.getElementById('feedbackStatus');

  const codeViewerModal = document.getElementById('codeViewerModal');
  const codeViewerBackdrop = document.getElementById('codeViewerBackdrop');
  const closeCodeViewerBtn = document.getElementById('closeCodeViewerBtn');
  const codeViewerTitle = document.getElementById('codeViewerTitle');
  const codeViewerMeta = document.getElementById('codeViewerMeta');
  const codeViewerStatus = document.getElementById('codeViewerStatus');
  const codeViewerBody = document.getElementById('codeViewerBody');

  let currentInvestigationId = null;
  let selectedRating = null;
  let lastFocusedElement = null;

  function applyTheme(theme) {
    document.documentElement.setAttribute('data-theme', theme);
    localStorage.setItem('devsage-theme', theme);
    themeToggle.textContent = theme === 'dark' ? 'Light Mode' : 'Dark Mode';
    themeToggle.setAttribute('aria-pressed', String(theme === 'dark'));
    if (hljsThemeLink) {
      hljsThemeLink.href =
        theme === 'dark'
          ? 'https://cdnjs.cloudflare.com/ajax/libs/highlight.js/11.10.0/styles/github-dark.min.css'
          : 'https://cdnjs.cloudflare.com/ajax/libs/highlight.js/11.10.0/styles/github.min.css';
    }
  }

  applyTheme(localStorage.getItem('devsage-theme') || 'dark');
  themeToggle.addEventListener('click', () => {
    const current = document.documentElement.getAttribute('data-theme') || 'dark';
    applyTheme(current === 'dark' ? 'light' : 'dark');
  });

  function setStatus(el, message, isError) {
    el.textContent = message;
    el.className = 'status ' + (message ? (isError ? 'status-err' : 'status-ok') : '');
  }

  function resetStages() {
    [stageIndexing, stageRetrieving, stageAnalyzing].forEach((el) => {
      el.className = 'stage-pill';
    });
  }

  function setStage(stage) {
    resetStages();
    if (stage === 'indexing') {
      stageIndexing.classList.add('active');
    } else if (stage === 'indexing-done') {
      stageIndexing.classList.add('done');
    } else if (stage === 'retrieving') {
      stageIndexing.classList.add('done');
      stageRetrieving.classList.add('active');
    } else if (stage === 'analyzing') {
      stageIndexing.classList.add('done');
      stageRetrieving.classList.add('done');
      stageAnalyzing.classList.add('active');
    } else if (stage === 'done') {
      stageIndexing.classList.add('done');
      stageRetrieving.classList.add('done');
      stageAnalyzing.classList.add('done');
    }
  }

  function isLikelyUnifiedDiff(text) {
    if (!text) return false;
    const lines = text.split('\n');
    const hasHunk = lines.some((l) => /^@@\s+-\d+/.test(l));
    const hasHeaders = lines.some((l) => l.startsWith('--- ')) && lines.some((l) => l.startsWith('+++ '));
    const hasChanges =
      lines.some((l) => l.startsWith('+') && !l.startsWith('+++')) &&
      lines.some((l) => l.startsWith('-') && !l.startsWith('---'));
    return hasHunk || (hasHeaders && hasChanges);
  }

  function renderDiff(diffText) {
    diffBlock.innerHTML = '';
    diffFallbackNote.classList.add('hidden');

    if (!diffText || !diffText.trim()) {
      diffBlock.textContent = 'No diff suggested.';
      copyDiffBtn.classList.add('hidden');
      downloadPatchBtn.classList.add('hidden');
      return;
    }

    copyDiffBtn.classList.remove('hidden');

    if (!isLikelyUnifiedDiff(diffText)) {
      diffFallbackNote.textContent = 'Suggested fix is not in unified diff format — showing plain code.';
      diffFallbackNote.classList.remove('hidden');
      downloadPatchBtn.classList.add('hidden');
      diffBlock.textContent = diffText;
      return;
    }

    downloadPatchBtn.classList.remove('hidden');
    diffText.split('\n').forEach((line) => {
      const span = document.createElement('span');
      if (line.startsWith('+') && !line.startsWith('+++')) {
        span.className = 'diff-add';
      } else if (line.startsWith('-') && !line.startsWith('---')) {
        span.className = 'diff-del';
      } else if (line.startsWith('@@') || line.startsWith('---') || line.startsWith('+++')) {
        span.className = 'diff-meta';
      }
      span.textContent = line;
      diffBlock.appendChild(span);
    });
  }

  function updateFeedbackButtons(rating) {
    selectedRating = rating;
    thumbUpBtn.classList.toggle('btn-active', rating === 'up');
    thumbDownBtn.classList.toggle('btn-active', rating === 'down');
    thumbUpBtn.setAttribute('aria-pressed', String(rating === 'up'));
    thumbDownBtn.setAttribute('aria-pressed', String(rating === 'down'));
  }

  function renderInvestigation(data) {
    const { investigationId, answer, retrievedChunks, verification, feedback } = data;
    currentInvestigationId = investigationId || null;
    resultsSection.classList.remove('hidden');

    exportMdBtn.classList.toggle('hidden', !currentInvestigationId);
    feedbackSection.classList.toggle('hidden', !currentInvestigationId);
    updateFeedbackButtons(feedback ? feedback.rating : null);
    feedbackComment.value = feedback ? feedback.comment || '' : '';
    setStatus(feedbackStatus, '', false);

    supportBadge.textContent = answer.supported ? 'Supported' : 'Insufficient Evidence';
    supportBadge.className = 'badge ' + (answer.supported ? 'badge-ok' : 'badge-err');

    const conf = (answer.confidence || 'low').toLowerCase();
    confidenceBadge.textContent = 'Confidence: ' + conf;
    confidenceBadge.className =
      'badge ' + (conf === 'high' ? 'badge-ok' : conf === 'medium' ? 'badge-warn' : 'badge-err');

    rootCauseText.textContent = answer.likelyRootCause;

    evidenceList.innerHTML = '';
    if (!answer.evidence || answer.evidence.length === 0) {
      const li = document.createElement('li');
      li.textContent = 'No verified file/line citations available.';
      evidenceList.appendChild(li);
    } else {
      answer.evidence.forEach((ev) => {
        const li = document.createElement('li');
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'citation-link';
        btn.textContent = `${ev.filePath}:${ev.startLine}-${ev.endLine}`;
        btn.setAttribute('aria-label', `Open ${ev.filePath} lines ${ev.startLine} to ${ev.endLine}`);
        btn.addEventListener('click', () => openCodeViewer(ev.filePath, ev.startLine, ev.endLine));
        li.appendChild(btn);

        if (ev.reason) {
          li.appendChild(document.createTextNode(' — ' + ev.reason));
        }
        evidenceList.appendChild(li);
      });
    }

    renderDiff(answer.suggestedFixDiff);

    checkList.innerHTML = '';
    if (!answer.whatElseToCheck || answer.whatElseToCheck.length === 0) {
      const li = document.createElement('li');
      li.textContent = 'None specified.';
      checkList.appendChild(li);
    } else {
      answer.whatElseToCheck.forEach((item) => {
        const li = document.createElement('li');
        li.textContent = item;
        checkList.appendChild(li);
      });
    }

    verificationSummary.textContent =
      `Verified citations: ${verification?.verifiedCount ?? 0}, Rejected citations: ${verification?.rejectedCount ?? 0}`;

    retrievedChunksBody.innerHTML = '';
    (retrievedChunks || []).forEach((c) => {
      const tr = document.createElement('tr');
      const cells = [
        `#${c.fusedRank || '-'}`,
        c.filePath,
        c.symbolName || 'top-level',
        `${c.startLine}-${c.endLine}`,
        String(c.vectorScore ?? 0),
        String(c.keywordScore ?? 0),
        c.stackBoosted ? `Yes (+${c.stackBoost})` : 'No',
        String(c.finalScore ?? 0),
      ];
      cells.forEach((val) => {
        const td = document.createElement('td');
        td.textContent = val;
        tr.appendChild(td);
      });
      retrievedChunksBody.appendChild(tr);
    });
  }

  async function openCodeViewer(filePath, startLine = null, endLine = null) {
    const repoId = repoSelect.value;
    if (!repoId) return;

    lastFocusedElement = document.activeElement;
    codeViewerModal.classList.remove('hidden');
    codeViewerTitle.textContent = filePath;
    codeViewerMeta.textContent = startLine ? `Highlighted lines ${startLine}–${endLine || startLine}` : 'Full file';
    codeViewerBody.innerHTML = '';
    setStatus(codeViewerStatus, 'Loading file...', false);
    closeCodeViewerBtn.focus();

    try {
      const res = await fetch(
        `/api/repositories/${encodeURIComponent(repoId)}/file?path=${encodeURIComponent(filePath)}`
      );
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Could not load file.');

      setStatus(codeViewerStatus, '', false);
      codeViewerMeta.textContent =
        `${data.language} • ${data.lineCount} lines` +
        (startLine ? ` • Highlighted ${startLine}–${endLine || startLine}` : '');

      const lines = String(data.content || '').split('\n');
      let firstHighlightedEl = null;

      lines.forEach((lineText, idx) => {
        const lineNum = idx + 1;
        const row = document.createElement('div');
        const isCited =
          startLine !== null && lineNum >= startLine && lineNum <= (endLine || startLine);
        row.className = 'code-line' + (isCited ? ' code-line-cited' : '');

        const numSpan = document.createElement('span');
        numSpan.className = 'line-num';
        numSpan.textContent = String(lineNum);

        const codeSpan = document.createElement('span');
        codeSpan.className = 'line-code';
        if (window.hljs && typeof window.hljs.highlight === 'function') {
          const lang = data.language === 'python' ? 'python' : 'javascript';
          codeSpan.innerHTML = window.hljs.highlight(lineText, { language: lang, ignoreIllegals: true }).value;
        } else {
          codeSpan.textContent = lineText;
        }

        row.appendChild(numSpan);
        row.appendChild(codeSpan);
        codeViewerBody.appendChild(row);

        if (isCited && !firstHighlightedEl) {
          firstHighlightedEl = row;
        }
      });

      if (firstHighlightedEl) {
        firstHighlightedEl.scrollIntoView({ block: 'center' });
      }
    } catch (err) {
      setStatus(codeViewerStatus, err.message, true);
    }
  }

  function closeCodeViewer() {
    codeViewerModal.classList.add('hidden');
    if (lastFocusedElement && typeof lastFocusedElement.focus === 'function') {
      lastFocusedElement.focus();
    }
  }

  closeCodeViewerBtn.addEventListener('click', closeCodeViewer);
  codeViewerBackdrop.addEventListener('click', closeCodeViewer);
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && !codeViewerModal.classList.contains('hidden')) {
      closeCodeViewer();
    }
  });

  function renderFileTree(files) {
    fileTree.innerHTML = '';
    if (!files || files.length === 0) {
      const p = document.createElement('p');
      p.className = 'empty-state';
      p.textContent = 'No indexed files.';
      fileTree.appendChild(p);
      return;
    }

    const byFolder = new Map();
    files.forEach((f) => {
      const idx = f.filePath.lastIndexOf('/');
      const folder = idx === -1 ? '(root)' : f.filePath.slice(0, idx);
      if (!byFolder.has(folder)) byFolder.set(folder, []);
      byFolder.get(folder).push(f);
    });

    for (const [folder, folderFiles] of byFolder.entries()) {
      const folderEl = document.createElement('div');
      folderEl.className = 'tree-folder';
      folderEl.textContent = folder;
      fileTree.appendChild(folderEl);

      folderFiles.forEach((f) => {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'tree-file-btn';
        btn.setAttribute('role', 'treeitem');
        const shortName = f.filePath.split('/').pop();
        btn.textContent = `${shortName} (${f.lineCount}L, ${f.chunkCount}C)`;
        btn.addEventListener('click', () => openCodeViewer(f.filePath));
        fileTree.appendChild(btn);
      });
    }
  }

  async function loadRepoSidebarData() {
    const repoId = repoSelect.value;
    deleteRepoBtn.disabled = !repoId;

    if (!repoId) {
      repoStats.innerHTML = '<p class="empty-state">Select a repository to view stats and files.</p>';
      fileTree.innerHTML = '<p class="empty-state">No files loaded.</p>';
      historyList.innerHTML = '<li class="empty-state">No investigations yet.</li>';
      return;
    }

    try {
      const [filesRes, historyRes] = await Promise.all([
        fetch(`/api/repositories/${encodeURIComponent(repoId)}/files`),
        fetch(`/api/repositories/${encodeURIComponent(repoId)}/investigations`),
      ]);
      const filesData = await filesRes.json();
      const historyData = await historyRes.json();

      if (filesRes.ok && filesData.stats) {
        const { fileCount, chunkCount, languages } = filesData.stats;
        repoStats.innerHTML = '';
        [
          ['Files', fileCount],
          ['Chunks', chunkCount],
          ['Python', languages.python || 0],
          ['JavaScript', languages.javascript || 0],
        ].forEach(([label, value]) => {
          const card = document.createElement('div');
          card.className = 'stat-card';
          const lbl = document.createElement('span');
          lbl.className = 'stat-label';
          lbl.textContent = label;
          const val = document.createElement('span');
          val.className = 'stat-value';
          val.textContent = String(value);
          card.appendChild(lbl);
          card.appendChild(val);
          repoStats.appendChild(card);
        });
        renderFileTree(filesData.files);
      }

      historyList.innerHTML = '';
      const items = historyData.investigations || [];
      if (items.length === 0) {
        const li = document.createElement('li');
        li.className = 'empty-state';
        li.textContent = 'No investigations yet.';
        historyList.appendChild(li);
      } else {
        items.forEach((item) => {
          const li = document.createElement('li');
          const btn = document.createElement('button');
          btn.type = 'button';
          btn.className = 'history-btn';

          const title = document.createElement('span');
          title.className = 'history-title';
          title.textContent = item.queryText.split('\n')[0].slice(0, 60);

          const meta = document.createElement('span');
          meta.className = 'history-meta';
          const fb = item.feedbackRating === 'up' ? ' 👍' : item.feedbackRating === 'down' ? ' 👎' : '';
          meta.textContent = `#${item.id} • ${item.supported ? 'Supported' : 'Insufficient'} (${item.confidence})${fb}`;

          btn.appendChild(title);
          btn.appendChild(meta);
          btn.addEventListener('click', () => loadSavedInvestigation(item.id));
          li.appendChild(btn);
          historyList.appendChild(li);
        });
      }
    } catch (err) {
      repoStats.innerHTML = '';
      const p = document.createElement('p');
      p.className = 'status-err';
      p.textContent = err.message;
      repoStats.appendChild(p);
    }
  }

  async function loadSavedInvestigation(invId) {
    setStatus(investigateStatus, `Loading saved investigation #${invId}...`, false);
    try {
      const res = await fetch(`/api/investigations/${encodeURIComponent(invId)}`);
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Could not load investigation.');
      document.getElementById('queryText').value = data.queryText || '';
      renderInvestigation(data);
      setStage('done');
      setStatus(investigateStatus, `Loaded saved investigation #${invId} (no LLM call).`, false);
    } catch (err) {
      setStatus(investigateStatus, err.message, true);
    }
  }

  async function refreshRepositories(selectedId) {
    const res = await fetch('/api/repositories');
    const data = await res.json();
    const repos = data.repositories || [];

    repoSelect.innerHTML = '';
    if (repos.length === 0) {
      const opt = document.createElement('option');
      opt.value = '';
      opt.textContent = 'No repositories indexed yet';
      repoSelect.appendChild(opt);
    } else {
      repos.forEach((repo) => {
        const opt = document.createElement('option');
        opt.value = String(repo.id);
        opt.textContent = `#${repo.id} — ${repo.name}`;
        if (selectedId && Number(selectedId) === repo.id) {
          opt.selected = true;
        }
        repoSelect.appendChild(opt);
      });
    }
    await loadRepoSidebarData();
  }

  uploadForm.addEventListener('submit', async (event) => {
    event.preventDefault();
    const fileInput = document.getElementById('repoZip');
    const nameInput = document.getElementById('repoName');
    if (!fileInput.files || fileInput.files.length === 0) {
      setStatus(uploadStatus, 'Please choose a .zip file.', true);
      return;
    }

    const formData = new FormData();
    formData.append('repoZip', fileInput.files[0]);
    if (nameInput.value.trim()) {
      formData.append('name', nameInput.value.trim());
    }

    uploadBtn.disabled = true;
    setStage('indexing');
    setStatus(uploadStatus, 'Indexing ZIP, parsing with tree-sitter, and generating embeddings...', false);

    try {
      const res = await fetch('/api/repositories', { method: 'POST', body: formData });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Upload failed.');

      setStage('indexing-done');
      await refreshRepositories(data.repositoryId);
      setStatus(
        uploadStatus,
        `Indexed "${data.name}": ${data.fileCount} files, ${data.chunkCount} chunks (${data.skippedCount} skipped).`,
        false
      );
      uploadForm.reset();
    } catch (err) {
      resetStages();
      setStatus(uploadStatus, err.message, true);
    } finally {
      uploadBtn.disabled = false;
    }
  });

  deleteRepoBtn.addEventListener('click', async () => {
    const repoId = repoSelect.value;
    if (!repoId) return;
    deleteRepoBtn.disabled = true;
    try {
      const res = await fetch(`/api/repositories/${encodeURIComponent(repoId)}`, { method: 'DELETE' });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Delete failed.');
      await refreshRepositories();
      setStatus(uploadStatus, `Deleted repository #${repoId}.`, false);
    } catch (err) {
      setStatus(uploadStatus, err.message, true);
    } finally {
      deleteRepoBtn.disabled = !repoSelect.value;
    }
  });

  repoSelect.addEventListener('change', loadRepoSidebarData);

  investigateForm.addEventListener('submit', async (event) => {
    event.preventDefault();
    const repositoryId = repoSelect.value;
    const queryText = document.getElementById('queryText').value;

    if (!repositoryId) {
      setStatus(investigateStatus, 'Please upload and select a repository first.', true);
      return;
    }

    investigateBtn.disabled = true;
    setStage('retrieving');
    setStatus(investigateStatus, 'Retrieving relevant code...', false);
    streamPreview.textContent = '';
    streamPreview.classList.add('hidden');

    try {
      const res = await fetch('/api/investigate/stream', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ repositoryId: Number(repositoryId), queryText }),
      });

      if (!res.ok || !res.body) {
        const errBody = await res.json().catch(() => ({}));
        throw new Error(errBody.error || 'Investigation failed.');
      }

      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';
      let finalResult = null;

      while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });

        const frames = buffer.split('\n\n');
        buffer = frames.pop() || '';

        for (const frame of frames) {
          let eventName = 'message';
          let dataLine = '';
          for (const line of frame.split('\n')) {
            if (line.startsWith('event:')) eventName = line.slice(6).trim();
            if (line.startsWith('data:')) dataLine += line.slice(5).trim();
          }
          if (!dataLine) continue;

          const payload = JSON.parse(dataLine);
          if (eventName === 'stage') {
            setStage(payload.stage);
            setStatus(investigateStatus, payload.message || payload.stage, false);
          } else if (eventName === 'token') {
            streamPreview.classList.remove('hidden');
            streamPreview.textContent += payload.delta || '';
            streamPreview.scrollTop = streamPreview.scrollHeight;
          } else if (eventName === 'result') {
            finalResult = payload;
          } else if (eventName === 'error') {
            throw new Error(payload.error || 'Investigation failed.');
          }
        }
      }

      if (!finalResult) {
        throw new Error('Investigation stream closed without a final result.');
      }

      streamPreview.classList.add('hidden');
      setStage('done');
      renderInvestigation(finalResult);
      setStatus(investigateStatus, 'Investigation complete.', false);
      await loadRepoSidebarData();
    } catch (err) {
      resetStages();
      streamPreview.classList.add('hidden');
      setStatus(investigateStatus, err.message, true);
    } finally {
      investigateBtn.disabled = false;
    }
  });

  copyDiffBtn.addEventListener('click', async () => {
    const text = diffBlock.textContent || '';
    if (!text) return;
    await navigator.clipboard.writeText(text);
    copyDiffBtn.textContent = 'Copied!';
    setTimeout(() => {
      copyDiffBtn.textContent = 'Copy';
    }, 1500);
  });

  downloadPatchBtn.addEventListener('click', () => {
    const text = diffBlock.textContent || '';
    if (!text) return;
    const blob = new Blob([text + '\n'], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `devsage-fix-${currentInvestigationId || 'patch'}.patch`;
    a.click();
    URL.revokeObjectURL(url);
  });

  exportMdBtn.addEventListener('click', () => {
    if (!currentInvestigationId) return;
    window.location.href = `/api/investigations/${encodeURIComponent(currentInvestigationId)}/export`;
  });

  thumbUpBtn.addEventListener('click', () => updateFeedbackButtons('up'));
  thumbDownBtn.addEventListener('click', () => updateFeedbackButtons('down'));

  saveFeedbackBtn.addEventListener('click', async () => {
    if (!currentInvestigationId) return;
    if (!selectedRating) {
      setStatus(feedbackStatus, 'Please choose 👍 or 👎 first.', true);
      return;
    }
    try {
      const res = await fetch(`/api/investigations/${encodeURIComponent(currentInvestigationId)}/feedback`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ rating: selectedRating, comment: feedbackComment.value }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Could not save feedback.');
      setStatus(feedbackStatus, 'Feedback saved.', false);
      await loadRepoSidebarData();
    } catch (err) {
      setStatus(feedbackStatus, err.message, true);
    }
  });

  loadRepoSidebarData();
})();
