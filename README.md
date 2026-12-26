# Your Job For You

AI agents that do the paperwork of a Head of English. They draft it, you approve it. Nothing is sent, saved or recorded until you say yes.

![The home screen, with buttons for each job, urgent items and a to-do list](docs/screenshot.jpg)

**What it drafts:** replies to parents, students and staff, a to-do list from your emails, marking and feedback, worksheets and homework with marking rubrics, reports, cover lessons, schemes of work, moderation notes, support plans, exam deadlines, meeting agendas, budget notes, training plans and events.

## What connects to what

You connect everything **inside this app**. You don't set anything up in ChatGPT itself.

| | Where you do it | What it's for |
|---|---|---|
| **OpenAI key** | Get it from OpenAI's website, paste it into this app | Lets the app use ChatGPT's models to write drafts |
| **Your email** | This app, under **Settings** | Lets the app collect emails and send the replies you approve |

Don't link your email to ChatGPT. The app reads your email itself and sends OpenAI only what it needs to write each draft.

**Which model it uses:** GPT-6 Luna, OpenAI's small, low-cost model. It never switches to a bigger one such as Astra.

## Set it up

### 1. Install Node.js

It's free: [nodejs.org/en/download](https://nodejs.org/en/download). Click through the installer.

### 2. Download this app

At the top of this page choose **Code**, then **Download ZIP**. Right-click the file and choose **Extract All**.

### 3. Start it

Open the folder and double-click **`start.cmd`**. On a Mac or Linux, open a terminal in the folder and run `sh start.command`.

Your browser opens with a made-up school to explore. Keep the black window open while you use the app.

### 4. Connect ChatGPT's models

1. Sign in at [platform.openai.com](https://platform.openai.com) and add a little credit under **Billing**. This is separate from a ChatGPT subscription.
2. Go to [API keys](https://platform.openai.com/api-keys), create a key and copy it.
3. In the app, open **Settings**, paste the key and choose **Connect**.

The agents now write their own drafts for the made-up school. Treat the key like a password: don't share it or put it on GitHub.

### 5. Add your school

In **Settings**, choose **Set up my school**. The app creates blank files for you. Fill them in with Excel or Google Sheets ([what goes in each one](docs/school-files.md)), then close the app and start it again.

Do this before linking email. The app only opens emails from parents, students and staff listed in these files.

### 6. Link your email

This works with Gmail and school Google accounts. The same sign-in also links Google Classroom and Google Docs.

1. Get two codes from Google, called a **Client ID** and a **Client secret**. The [step-by-step guide](docs/connect-google.md) shows where to click. Your school's IT team may need to do this part.
2. In the app, open **Settings**, paste both codes and choose **Save codes**.
3. Choose **Connect Google**, sign in with your school account, and leave every box ticked.

New emails arrive every 10 minutes while the app is open, with a reply already drafted.

**Not using Google?** Skip this step. Outlook, Teams and other apps aren't linked yet, but you can paste an email or a piece of work into the app and copy the result out.

## Make it yours

In **Settings** you can change the name at the top and choose light or dark colours. To change how an agent works, choose **Your agents** there, open one and edit its instructions.

The layout fits phone screens, but for safety the app only opens on the computer it runs on.

## See how good it is

Open a terminal in the app's folder and run this to put the AI through 25 realistic pieces of work, such as an angry parent, essays from weak to strong, and an email with a hidden welfare worry:

```
node scenarios/run.mjs
```

It uses a small amount of credit and writes a report you can read to `data/scenario-report.md`.

## Before using real student information

- **Get your school's permission.** The school is responsible for its students' data.
- **Read before you approve.** The agents cite sources and check themselves, but they can still be wrong.
- **You are the marker.** Exam boards don't allow AI to be the only marker of coursework.
- **Don't rely on it to spot welfare concerns.** It holds back worrying messages for you, but it can miss them.
- **Replace the sample marking criteria** with your exam board's.

[How it protects information](docs/privacy.md)

## If something goes wrong

| Problem | Try this |
|---|---|
| Nothing opens | Go to http://127.0.0.1:4310 in your browser |
| "Node.js is too old" | Install the latest version from step 1 |
| "Did not accept the key" | Copy the key again. It starts with `sk-` |
| "No credit left" | Add credit under Billing at platform.openai.com |
| Google stopped working | Settings > Disconnect, then Connect Google again |
| An agent does things you don't like | Settings > Your agents, open it and edit its instructions |
