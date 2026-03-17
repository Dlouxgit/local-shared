const els = {
  dropzone: document.getElementById("dropzone"),
  fileInput: document.getElementById("fileInput"),
  refreshBtn: document.getElementById("refreshBtn"),
  searchInput: document.getElementById("searchInput"),
  status: document.getElementById("status"),
  tbody: document.getElementById("fileTbody"),
};

let cachedFiles = [];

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
    tdName.appendChild(a);

    const tdSize = document.createElement("td");
    tdSize.className = "num";
    tdSize.textContent = formatBytes(size);

    const tdTime = document.createElement("td");
    tdTime.textContent = modTime;

    const tdCopy = document.createElement("td");
    tdCopy.className = "num";
    const btn = document.createElement("button");
    btn.className = "btn btn-small";
    btn.type = "button";
    btn.textContent = "复制链接";
    btn.addEventListener("click", async () => {
      const link = new URL(url, window.location.href).toString();
      try {
        await navigator.clipboard.writeText(link);
        setStatus("已复制链接", "ok");
      } catch {
        setStatus("复制失败（浏览器权限限制）", "error");
      }
    });
    tdCopy.appendChild(btn);

    tr.appendChild(tdName);
    tr.appendChild(tdSize);
    tr.appendChild(tdTime);
    tr.appendChild(tdCopy);
    els.tbody.appendChild(tr);
  }

  return filtered.length;
}

async function uploadFiles(fileList) {
  const files = Array.from(fileList || []);
  if (files.length === 0) return;

  setStatus(`上传中…（${files.length} 个文件）`);
  const form = new FormData();
  for (const file of files) form.append("file", file, file.name);

  const res = await fetch("/api/upload", { method: "POST", body: form });
  if (!res.ok) {
    const text = await res.text().catch(() => "");
    setStatus(`上传失败：${res.status} ${text}`.trim(), "error");
    return;
  }

  const data = await res.json();
  const count = Array.isArray(data.uploaded) ? data.uploaded.length : 0;
  setStatus(`上传完成：${count} 个文件`, "ok");
  await refreshList();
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

refreshList().catch(() => setStatus("初始化失败", "error"));
