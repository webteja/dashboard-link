import JSZip from 'jszip';

// Eagerly bundle all MV3 extension source files & Firebase rules at build time
const extensionRawFiles = import.meta.glob('/extension/**/*.{json,js,html,css,md}', {
  query: '?raw',
  import: 'default',
  eager: true,
}) as Record<string, string>;

const rootRulesFiles = import.meta.glob(['/firestore.rules', '/storage.rules'], {
  query: '?raw',
  import: 'default',
  eager: true,
}) as Record<string, string>;

async function renderIrisIconPng(size: number): Promise<Blob> {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    return new Blob([], { type: 'image/png' });
  }

  const cx = size / 2;
  const cy = size / 2;

  ctx.clearRect(0, 0, size, size);

  // Outer machined slate ring
  ctx.beginPath();
  ctx.arc(cx, cy, size * 0.44, 0, Math.PI * 2);
  ctx.fillStyle = '#1e293b';
  ctx.fill();

  // Frosted blue-silver iris glass ring
  ctx.beginPath();
  ctx.arc(cx, cy, size * 0.3, 0, Math.PI * 2);
  ctx.fillStyle = '#94b4e0';
  ctx.fill();

  // Inner aperture pupil
  ctx.beginPath();
  ctx.arc(cx, cy, size * 0.14, 0, Math.PI * 2);
  ctx.fillStyle = '#0f172a';
  ctx.fill();

  return new Promise((resolve) => {
    canvas.toBlob((blob) => resolve(blob || new Blob([], { type: 'image/png' })), 'image/png');
  });
}

export function getPackagedFileManifest(): Array<{ path: string; bytes: number }> {
  const list: Array<{ path: string; bytes: number }> = [];
  for (const [fullPath, content] of Object.entries(extensionRawFiles)) {
    list.push({
      path: fullPath.replace(/^\/extension\//, ''),
      bytes: new Blob([content]).size,
    });
  }
  for (const [fullPath, content] of Object.entries(rootRulesFiles)) {
    list.push({
      path: fullPath.replace(/^\//, ''),
      bytes: new Blob([content]).size,
    });
  }
  [16, 32, 48, 128].forEach((s) => {
    list.push({ path: `icons/icon${s}.png`, bytes: s * 12 });
  });
  return list.sort((a, b) => a.path.localeCompare(b.path));
}

export async function downloadExtensionZip(): Promise<{ fileCount: number; filename: string }> {
  const zip = new JSZip();
  const rootFolder = zip.folder('iris-private-tabs-extension');
  if (!rootFolder) throw new Error('Unable to create ZIP archive.');

  let fileCount = 0;

  for (const [fullPath, content] of Object.entries(extensionRawFiles)) {
    const relPath = fullPath.replace(/^\/extension\//, '');
    rootFolder.file(relPath, content);
    fileCount += 1;
  }

  for (const [fullPath, content] of Object.entries(rootRulesFiles)) {
    const relPath = fullPath.replace(/^\//, '');
    rootFolder.file(relPath, content);
    fileCount += 1;
  }

  for (const size of [16, 32, 48, 128]) {
    const pngBlob = await renderIrisIconPng(size);
    rootFolder.file(`icons/icon${size}.png`, pngBlob);
    fileCount += 1;
  }

  const blob = await zip.generateAsync({ type: 'blob' });
  const filename = 'iris-private-tabs-mv3-v2.0.0.zip';
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);

  return { fileCount, filename };
}

export function getRulesSource(): { firestore: string; storage: string } {
  return {
    firestore: rootRulesFiles['/firestore.rules'] || '',
    storage: rootRulesFiles['/storage.rules'] || '',
  };
}
