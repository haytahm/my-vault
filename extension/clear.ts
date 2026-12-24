// This page never has focus, so the older copy command is the one that works here.
document.addEventListener('copy', (event) => {
  event.preventDefault();
  event.clipboardData!.setData('text/plain', ' ');
});
document.querySelector('textarea')!.select();
const ok = document.execCommand('copy');
// The system clipboard is written a moment later: closing at once would cancel it.
setTimeout(() => void chrome.runtime.sendMessage(ok ? 'cleared' : 'clear-clipboard'), 500);
export {};
