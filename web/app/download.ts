export async function saveDownload(response: Response, fallback: string) {
  const encoded = /filename\*=UTF-8''([^;]+)/i.exec(response.headers.get('Content-Disposition') ?? '')?.[1];
  let name = fallback;
  if (encoded) {
    try { name = decodeURIComponent(encoded); } catch { /* Keep the displayed name. */ }
  }
  const url = URL.createObjectURL(await response.blob());
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  document.body.append(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 30_000);
}
