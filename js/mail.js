// Gmail and Outlook side by side. A reply always leaves from the account the email came to.
import { alreadyAnswered, googleLinked, sendMail, sync } from './google.js';
import { answeredInOutlook, outlookLinked, sendOutlook, syncOutlook } from './outlook.js';

export const mailLinked = () => googleLinked() || outlookLinked();
/** Which account sends this reply. Emails that were pasted in can go from either. */
export function sender(meta) {
  const from = meta.via ?? (meta.threadId ? 'gmail' : googleLinked() ? 'gmail' : 'outlook');
  return from === 'gmail' ? googleLinked() && 'gmail' : outlookLinked() && 'outlook';
}
export const answered = meta => sender(meta) === 'outlook' ? answeredInOutlook(meta) : alreadyAnswered(meta);
export const send = (meta, body) => sender(meta) === 'outlook' ? sendOutlook(meta, body) : sendMail(meta, body);
export const checkMail = async () => [googleLinked() && await sync(), outlookLinked() && await syncOutlook()].filter(Boolean).join('. ');
