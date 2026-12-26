# Privacy, and notes for IT

- **There is no server.** The app is a web page. Drafts, marks, files, the OpenAI key and history are kept in the browser on the device. They are not encrypted, so use a device with a lock.
- **What goes to OpenAI:** the email or work being handled, plus the facts needed to answer it. Names in the school's files, email addresses and phone numbers are swapped for placeholders first. Names that aren't in the files are not caught, and the text itself can still be personal.
- **OpenAI** says that data sent through its API isn't used for training unless you opt in, and may be kept for up to 30 days to check for abuse. [OpenAI's page](https://developers.openai.com/api/docs/guides/your-data)
- **Welfare concerns:** messages with certain worrying phrases are kept away from the AI and shown to the user first. The AI also looks for less obvious signs. Neither catches everything.
- **Emails can't give the AI orders.** Agents can only write a draft. They can't send, delete or open anything.
- **To delete everything,** choose **Settings > Delete everything**.
- **Hosting:** other pages on the same web address (for example, the same person's other GitHub Pages sites) could read what the app stores. For real student information, host it on an address of its own.

## What the app asks Google for

Use a **Web application** client. The app shows the exact address to add under Authorised JavaScript origins.

| Permission | Why |
|---|---|
| `gmail.readonly` | Read unread inbox messages from the last 7 days. The app looks at who sent each one, and opens only those from people in the school's files |
| `gmail.send` | Send a reply after the user approves it |
| `classroom.courses.readonly`, `classroom.rosters.readonly`, `classroom.coursework.students.readonly` | Find work handed in to the user's own classes |
| `drive.readonly` | Read the Google Docs that students attach |
| `drive.file` | Save approved documents |

If sign-in is blocked, open the Admin console, go to **Security > Access and data control > API controls**, and mark the client ID as **Trusted**.

Handwritten work, PDFs and Word files can't be read yet. Marks can't be written into Classroom, because Google only lets the app that created an assignment do that. Download them from **History**.
