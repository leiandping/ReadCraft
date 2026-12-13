// Only the packaged page can talk to the desktop host. No remote document is navigated.
let sequence = 0;
const pending = new Map();
window.chrome?.webview?.addEventListener('message', ({ data }) => {
  const job = pending.get(data.id);
  if (!job) return;
  pending.delete(data.id);
  if (data.error) job.reject(new Error(data.error));
  else job.resolve(data.result);
});

export function native(action, value = '') {
  return new Promise((resolve, reject) => {
    if (!window.chrome?.webview) return reject(new Error('请通过 ReadCraft.exe 打开。'));
    const id = ++sequence;
    pending.set(id, { resolve, reject });
    window.chrome.webview.postMessage({ id, action, value });
  });
}
