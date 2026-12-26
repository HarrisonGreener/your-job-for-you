// Runs before the page is drawn, so there is no flash of the wrong colours.
const saved = localStorage.getItem('your-job-theme');
if (saved === 'light' || saved === 'dark') document.documentElement.dataset.theme = saved;
const size = localStorage.getItem('your-job-size');
if (size === 'large' || size === 'largest') document.documentElement.dataset.size = size;
