const els = {
  dropzone: document.getElementById("dropzone"),
  fileInput: document.getElementById("fileInput"),
  refreshBtn: document.getElementById("refreshBtn"),
  searchInput: document.getElementById("searchInput"),
  status: document.getElementById("status"),
  progressWrap: document.getElementById("progressWrap"),
  progressBar: document.getElementById("progressBar"),
  progressText: document.getElementById("progressText"),
  previewModal: document.getElementById("previewModal"),
  previewClose: document.getElementById("previewClose"),
  previewTitle: document.getElementById("previewTitle"),
  previewBody: document.getElementById("previewBody"),
  tbody: document.getElementById("fileTbody"),
};

let cachedFiles = [];

const previewImageExts = new Set(["png", "jpg", "jpeg", "gif", "webp", "bmp", "svg", "avif"]);
const previewVideoExts = new Set(["mp4"]);
const previewAudioExts = new Set(["mp3"]);

function formatBytes(bytes) {
  const units = ["B", "KB", "MB", "GB", "TB"];
  let n = bytes;
  let u = 0;
  while (n >= 1024 && u < units.length - 1) {
    n /= 1024;
    u++;
  }
  const value = u === 0 ? `${n}` : n.toFixed(2);
  return `${value} ${units[u]}`;
}

function setStatus(text, kind = "") {
  els.status.textContent = text;
  els.status.dataset.kind = kind;
}

function showProgress() {
  els.progressWrap.classList.remove("hidden");
}

function hideProgress() {
  els.progressWrap.classList.add("hidden");
  els.progressBar.style.width = "0%";
  els.progressText.textContent = "";
}

function formatETA(seconds) {
  if (!Number.isFinite(seconds) || seconds < 0) return "";
  if (seconds < 60) return `${Math.ceil(seconds)}s`;
  const m = Math.floor(seconds / 60);
  const s = Math.ceil(seconds % 60);
  return `${m}m${s}s`;
}

function fileExtension(name) {
  const idx = String(name || "").lastIndexOf(".");
  if (idx <= 0) return "";
  return String(name).slice(idx + 1).toLowerCase();
}

function isPreviewable(name) {
  const ext = fileExtension(name);
  return previewImageExts.has(ext) || previewVideoExts.has(ext) || previewAudioExts.has(ext);
}

function closePreview() {
  if (els.previewModal.classList.contains("hidden")) return;
  for (const media of els.previewBody.querySelectorAll("video,audio")) {
    try {
      media.pause();
    } catch {}
  }
  els.previewModal.classList.add("hidden");
  els.previewBody.textContent = "";
  els.previewTitle.textContent = "";
}

function openPreview(name, url) {
  els.previewTitle.textContent = name;
  els.previewBody.textContent = "";

  const ext = fileExtension(name);
  if (previewImageExts.has(ext)) {
    const img = document.createElement("img");
    img.className = "preview-img";
    img.src = url;
    img.alt = name;
    els.previewBody.appendChild(img);
  } else if (previewVideoExts.has(ext)) {
    const video = document.createElement("video");
    video.className = "preview-video";
    video.controls = true;
    video.playsInline = true;
    video.preload = "metadata";
    const source = document.createElement("source");
    source.src = url;
    if (ext === "mp4") source.type = "video/mp4";
    video.appendChild(source);
    els.previewBody.appendChild(video);
    video.play().catch(() => {});
  } else if (previewAudioExts.has(ext)) {
    const audio = document.createElement("audio");
    audio.className = "preview-audio";
    audio.controls = true;
    audio.preload = "metadata";
    const source = document.createElement("source");
    source.src = url;
    source.type = "audio/mpeg";
    audio.appendChild(source);
    els.previewBody.appendChild(audio);
    audio.play().catch(() => {});
  } else {
    const p = document.createElement("p");
    p.textContent = "该文件类型暂不支持预览。";
    els.previewBody.appendChild(p);
  }

  const actions = document.createElement("div");
  actions.className = "preview-actions";

  const openLink = document.createElement("a");
  openLink.href = url;
  openLink.target = "_blank";
  openLink.rel = "noreferrer";
  openLink.textContent = "在新标签页打开";

  const downloadLink = document.createElement("a");
  downloadLink.href = url;
  downloadLink.download = name;
  downloadLink.textContent = "下载";

  actions.appendChild(openLink);
  actions.appendChild(downloadLink);
  els.previewBody.appendChild(actions);

  els.previewModal.classList.remove("hidden");
}

async function refreshList() {
  setStatus("加载中…");
  const res = await fetch("/api/list", { cache: "no-store" });
  if (!res.ok) {
    setStatus(`列表加载失败：${res.status}`, "error");
    return;
  }
  cachedFiles = await res.json();
  const shown = renderList(cachedFiles);
  setStatus(`显示 ${shown} / ${cachedFiles.length}`, "ok");
}

function renderList(files) {
  const q = els.searchInput.value.trim().toLowerCase();
  const filtered = q ? files.filter((f) => String(f.name || f.Name).toLowerCase().includes(q)) : files;

  els.tbody.textContent = "";
  for (const file of filtered) {
    const name = file.name ?? file.Name;
    const url = file.url ?? file.URL;
    const size = file.size ?? file.Size;
    const modTime = file.modTime ?? file.ModTime;

    const tr = document.createElement("tr");

    const tdName = document.createElement("td");
    const a = document.createElement("a");
    a.href = url;
    a.textContent = name;
    a.target = "_blank";
    a.rel = "noreferrer";
    a.addEventListener("click", (e) => {
      if (!isPreviewable(name)) return;
      if (e.defaultPrevented) return;
      if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      e.preventDefault();
      openPreview(name, url);
    });
    tdName.appendChild(a);

    const tdSize = document.createElement("td");
    tdSize.className = "num";
    tdSize.textContent = formatBytes(size);

    const tdTime = document.createElement("td");
    tdTime.textContent = modTime;

    const tdDownload = document.createElement("td");
    tdDownload.className = "num";
    const downloadBtn = document.createElement("button");
    downloadBtn.className = "btn btn-small";
    downloadBtn.type = "button";
    downloadBtn.textContent = "下载";
    downloadBtn.addEventListener("click", () => {
      const a = document.createElement("a");
      a.href = url;
      a.download = name;
      document.body.appendChild(a);
      a.click();
      a.remove();
    });
    tdDownload.appendChild(downloadBtn);

    const tdDelete = document.createElement("td");
    tdDelete.className = "num";
    const deleteBtn = document.createElement("button");
    deleteBtn.className = "btn btn-small btn-danger";
    deleteBtn.type = "button";
    deleteBtn.textContent = "删除";
    deleteBtn.addEventListener("click", async () => {
      if (!confirm(`确定删除：${name} ？`)) return;
      setStatus("删除中…");
      const res = await fetch(`/api/file/${encodeURIComponent(name)}`, { method: "DELETE" });
      if (!res.ok) {
        const text = await res.text().catch(() => "");
        setStatus(`删除失败：${res.status} ${text}`.trim(), "error");
        return;
      }
      setStatus("已删除", "ok");
      await refreshList();
    });
    tdDelete.appendChild(deleteBtn);

    tr.appendChild(tdName);
    tr.appendChild(tdSize);
    tr.appendChild(tdTime);
    tr.appendChild(tdDownload);
    tr.appendChild(tdDelete);
    els.tbody.appendChild(tr);
  }

  return filtered.length;
}

async function uploadFiles(fileList) {
  const files = Array.from(fileList || []);
  if (files.length === 0) return;

  const expectedTotal = files.reduce((sum, f) => sum + (f.size || 0), 0);

  setStatus(`上传中…（${files.length} 个文件）`);
  showProgress();
  els.progressText.textContent = expectedTotal ? `0 / ${formatBytes(expectedTotal)}` : "0";
  const form = new FormData();
  for (const file of files) form.append("file", file, file.name);

  const startedAt = performance.now();
  const xhr = new XMLHttpRequest();
  xhr.open("POST", "/api/upload", true);

  xhr.upload.onprogress = (e) => {
    const total = e.lengthComputable && e.total ? e.total : expectedTotal;
    const safeTotal = total > 0 ? total : 0;
    const percent = safeTotal ? Math.min(1, e.loaded / safeTotal) : 0;

    els.progressBar.style.width = `${Math.floor(percent * 100)}%`;

    const elapsed = (performance.now() - startedAt) / 1000;
    const speed = elapsed > 0.3 ? e.loaded / elapsed : 0;
    const eta = speed > 0 && safeTotal ? (safeTotal - e.loaded) / speed : NaN;

    const parts = [];
    if (safeTotal) {
      parts.push(`${formatBytes(e.loaded)} / ${formatBytes(safeTotal)} (${Math.floor(percent * 100)}%)`);
    } else {
      parts.push(`${formatBytes(e.loaded)}`);
    }
    if (speed > 0) parts.push(`${formatBytes(speed)}/s`);
    const etaText = formatETA(eta);
    if (etaText) parts.push(`剩余 ${etaText}`);

    els.progressText.textContent = parts.join(" · ");
  };

  xhr.onerror = () => {
    hideProgress();
    setStatus("上传失败：网络错误", "error");
  };
  xhr.onabort = () => {
    hideProgress();
    setStatus("已取消上传", "error");
  };
  xhr.onload = async () => {
    const ok = xhr.status >= 200 && xhr.status < 300;
    if (!ok) {
      hideProgress();
      setStatus(`上传失败：${xhr.status} ${String(xhr.responseText || "").trim()}`.trim(), "error");
      return;
    }

    let data;
    try {
      data = JSON.parse(xhr.responseText || "{}");
    } catch {
      hideProgress();
      setStatus("上传失败：响应解析错误", "error");
      return;
    }

    const count = Array.isArray(data.uploaded) ? data.uploaded.length : 0;
    hideProgress();
    setStatus(`上传完成：${count} 个文件`, "ok");
    await refreshList();
  };

  xhr.send(form);
}

els.refreshBtn.addEventListener("click", () => refreshList());
els.searchInput.addEventListener("input", () => {
  const shown = renderList(cachedFiles);
  setStatus(`显示 ${shown} / ${cachedFiles.length}`, "ok");
});
els.fileInput.addEventListener("change", (e) => uploadFiles(e.target.files));

function preventDefaults(e) {
  e.preventDefault();
  e.stopPropagation();
}

for (const evt of ["dragenter", "dragover", "dragleave", "drop"]) {
  els.dropzone.addEventListener(evt, preventDefaults, false);
}

els.dropzone.addEventListener("dragenter", () => els.dropzone.classList.add("over"));
els.dropzone.addEventListener("dragleave", () => els.dropzone.classList.remove("over"));
els.dropzone.addEventListener("drop", (e) => {
  els.dropzone.classList.remove("over");
  uploadFiles(e.dataTransfer.files);
});
els.dropzone.addEventListener("click", () => els.fileInput.click());
els.dropzone.addEventListener("keydown", (e) => {
  if (e.key === "Enter" || e.key === " ") {
    e.preventDefault();
    els.fileInput.click();
  }
});

els.previewClose.addEventListener("click", closePreview);
els.previewModal.addEventListener("click", (e) => {
  if (e.target && e.target.dataset && e.target.dataset.close) closePreview();
});
document.addEventListener("keydown", (e) => {
  if (e.key === "Escape") closePreview();
});

refreshList().catch(() => setStatus("初始化失败", "error"));
