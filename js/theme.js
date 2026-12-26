// Runs before the page is drawn, so there is no flash of the wrong colours.
const saved = localStorage.getItem('your-job-theme');
if (saved === 'light' || saved === 'dark') document.documentElement.dataset.theme = saved;
// Phones and computers offer to install the site. Kept for the button in Settings.
addEventListener('beforeinstallprompt', e => { e.preventDefault(); window.installOffer = e; });
