# Privacy, and notes for IT

- **Everything is kept on the user's computer.** There is no online database or server. Drafts, marks, files, history and sign-ins are saved in a folder called `Your Job For You`, in `%LOCALAPPDATA%` on Windows and `~/Library/Application Support` on a Mac. They are not encrypted, so use a computer account with a password.
- **Nothing is sent without approval.** Agents can only write drafts. They can't send, delete or open anything, and an email can't give them orders.
- **What goes to OpenAI:** every email or piece of work being handled, plus the facts needed to answer it. This includes emails about welfare. Newsletters and automatic messages are left out. Names in the school's files, email addresses and phone numbers are swapped for placeholders first. Names that aren't in the files are not caught, and the text itself can still be personal.
- **Training:** the app uses the person's own ChatGPT plan. OpenAI's guide to this kind of sign-in doesn't say whether what it sends is used for training. Check **Settings > Data controls** in ChatGPT before adding real students.
- **ChatGPT sign-in:** it happens on OpenAI's own page. The app never sees the password or the person's chats, and OpenAI never gets access to the inbox. [OpenAI's guide](https://developers.openai.com/siwc/token-sharing-open-source)
- **Welfare concerns:** worrying messages are marked urgent, with a reminder to follow the school's safeguarding procedure. This does not catch everything.
- **Complaints and tests:** some schools don't allow AI to be used for complaints, or for marking tests and exams that count. The app adds a reminder to both. For marking, the user must confirm that the marks are their own.
- **Learning support** details, such as a need or what helps, go to ChatGPT when a plan is written, with known names swapped out. This is sensitive, so get approval before adding that list. Leave the list out and the feature stays off.
- **Coursework:** exam boards in the UK say AI can’t be the only marker. A person must review all the work and decide the mark. [JCQ guidance](https://jcq.org.uk/exams-office/malpractice/artificial-intelligence) The app asks the user to confirm this for coursework, and records both its suggested mark and the final one.
- **School approval:** Singapore’s data protection commission has [guidelines for the education sector](https://pdpc.gov.sg/guidelines-and-consultation/2018/09/advisory-guidelines-for-the-education-sector). Ask the school’s data protection officer before adding real student information.
- **Running in the background:** once a school is set up, the app starts when the user signs in to the computer. On Windows it adds one entry under `HKCU\Software\Microsoft\Windows\CurrentVersion\Run`. On a Mac it adds one file to `~/Library/LaunchAgents`. Turning it off in **Settings** removes it. With no window open it reads email and writes drafts, but can't approve or send.
- **Phone access** is off until it's turned on. The phone's link holds a secret key and only works on the same Wi-Fi. The connection is not encrypted, so use it only on trusted Wi-Fi. Turning phone access off cancels the link.
- **To delete everything,** choose **Settings > Delete everything**.

## What the app asks Microsoft for

Register it as a **Mobile and desktop** app with the address `http://localhost/outlook/callback`. It signs in with PKCE and has no secret. The port changes, which Microsoft allows for `localhost`.

| Delegated permission | Why |
|---|---|
| `Mail.Read` | Read unread inbox messages from the last 7 days, and check whether a reply was already sent. Reads up to a year of inbox messages only if the user chooses **Sort older emails** |
| `Mail.Send` | Send a reply after the user approves it |
| `offline_access` | Stay signed in |

The app can't change, move or delete email in Outlook. It doesn't ask for files, Teams, calendars or contacts. If sign-in asks for admin approval, open the app registration, go to **API permissions** and choose **Grant admin consent**.

Disconnecting in the app deletes the sign-in from this computer. To cancel it at Microsoft too, remove the app at [myapps.microsoft.com](https://myapps.microsoft.com).

## What the app asks Google for

Use a **Desktop app** client.

| Permission | Why |
|---|---|
| `gmail.readonly` | Read unread inbox messages from the last 7 days, or up to a year if the user chooses **Sort older emails** |
| `gmail.send` | Send a reply after the user approves it |
| `classroom.courses.readonly`, `classroom.rosters.readonly`, `classroom.coursework.students.readonly` | Find work handed in to the user's own classes |
| `drive.readonly` | Read the Google Docs that students attach |
| `drive.file` | Save approved documents |

If sign-in is blocked, open the Admin console, go to **Security > Access and data control > API controls**, and mark the client ID as **Trusted**.

Work handed in through Classroom is read only if it's a Google Doc. For Word or PDF files, open **Mark work** and add the document. Handwriting and photos can't be read. Marks can't be written into Classroom, because Google only lets the app that created an assignment do that. Download them from **History**.

## What it learns from you

- **Marked examples** are kept on your computer. When a similar essay is marked, up to three examples go to ChatGPT with it, with known names swapped out.
- **Marks you change** are turned into averages, such as "about 1 mark lower for analysis". No essay or name is included.
- **Replies you edit** are turned into habits, such as shorter replies or a different greeting. A sentence only counts if it comes up twice, and never if it has a known name or a figure in it.

- **Your schedule and timetable** are kept on your computer. When you add a timetable as a document, its text goes to ChatGPT once so it can be read, with known names swapped out. A simple CSV with day, start and end columns is read without it.
- **Experts' documents** are kept on your computer. When you ask for a piece of work, the parts that expert needs go to ChatGPT, with known names swapped out.
- **Your email ending** is added on your computer and isn't sent to ChatGPT.
- **PDFs** are made on your computer.

You can see what an agent has learned, and make it forget, under **Settings > Your agents**.

## Older emails

**Sort older emails** runs on the computer and doesn't use ChatGPT. For each email it keeps the sender, date, subject and first 200 characters, for up to 2,000 emails. The rest is fetched only when the email is opened, or when it's used as background for a new reply. In that case up to 1,000 characters are kept.

When the same person writes again, the start of up to six earlier emails between them and the user goes to ChatGPT with the new one, with known names swapped out. That's up to 600 characters of each email and 500 of each reply. Emails that look like a worry about someone's safety are left out, but that check can miss some. This includes replies approved in the app. Nobody else's emails are included, and neither are replies sent from Outlook or Gmail directly. The user can see what was used by opening an email and choosing **Earlier emails the AI used**. That copy stays with the draft. **Empty this list** removes the older emails from the list, but not copies already kept with a draft.

## Private notes

Notes you add about a person stay in the app on your computer. You can also see them on a phone you've linked. They're never put in a reply or sent to ChatGPT.
