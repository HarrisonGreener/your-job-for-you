# Your Job For You

AI helpers that do a Head of English's paperwork. They write it, you check it. **Nothing is ever sent until you approve it.**

## [View it before you download](https://harrisongreener.github.io/your-job-for-you/)

This opens the real app in your browser, on a computer or phone, with a made-up school. There's nothing to download or connect, and nothing is sent.

![The Emails page, with replies written and ready to check](docs/emails.jpg)

<details><summary>More pictures</summary>

**Marking an essay**

![An essay with a suggested mark and a reason for each skill](docs/marking.jpg)

**On a phone**

<img src="docs/phone.jpg" width="280" alt="A reply to a complaint, ready to send from a phone">

</details>

It drafts replies to emails, marks work, plans what to teach again, creates worksheets with a marking rubric, and drafts the rest of the job: cover, reports, exam entries, meetings, a results review and more.

## What you need

- A Windows or Mac computer
- A ChatGPT Go, Plus, Pro or Business plan
- A school Google account (only if you want it to read your email)

It's one download. There's no code to run, no website to set up and nothing extra to pay.

## Set it up

### 1. Download the app

| Your device | How to get it |
|---|---|
| Windows | [Your-Job-For-You-Windows.exe](https://github.com/HarrisonGreener/your-job-for-you/releases/latest/download/Your-Job-For-You-Windows.exe) |
| Mac with an Apple chip (M1 or newer) | [Your-Job-For-You-Mac-Apple.zip](https://github.com/HarrisonGreener/your-job-for-you/releases/latest/download/Your-Job-For-You-Mac-Apple.zip) |
| Mac with an Intel chip | [Your-Job-For-You-Mac-Intel.zip](https://github.com/HarrisonGreener/your-job-for-you/releases/latest/download/Your-Job-For-You-Mac-Intel.zip) |
| iPhone or Android phone | Set up your computer first, then [get your own phone link](#6-put-it-on-your-phone) |

Not sure which Mac you have? Choose the Apple menu, then **About This Mac**.

### 2. Open it

The app isn't registered with Microsoft or Apple, so your computer warns you the first time.

- **Windows:** open the file. If you see a blue warning, choose **More info**, then **Run anyway**.
- **Mac:** open the zip, drag the app into **Applications** and open it. If it's blocked, open **System Settings > Privacy & Security**, scroll down and choose **Open Anyway**.

You'll see a made-up school with sample emails and work. Try anything you like: nothing is really sent.

### 3. Sign in with ChatGPT

1. On the Home page, choose **Continue with ChatGPT**.
2. Sign in on ChatGPT's own page and agree to let the app use your plan.

### 4. Add your school

1. On the Home page, choose **Set up my school**. The sample data goes away.
2. In **Settings > Your school > Your files**, download the **Blank** students file.
3. Fill it in with Excel or Google Sheets, and save it as **CSV**.
4. Choose **Add files** and pick it.
5. Add your handbook, policies and syllabus the same way, as Word, PDF or text files. The more you add, the better the drafts.

### 5. Link your email

Email links to this app, not to ChatGPT. One sign-in covers Gmail, Google Classroom and Google Docs.

**First, get a client ID from Google.** You do this once, and it takes about 10 minutes. Your school's IT team may need to do it.

1. Open [Google Cloud](https://console.cloud.google.com/projectcreate) with the school account and create a project.
2. Choose **Enable** on each of these pages: [Gmail](https://console.cloud.google.com/apis/library/gmail.googleapis.com), [Classroom](https://console.cloud.google.com/apis/library/classroom.googleapis.com) and [Drive](https://console.cloud.google.com/apis/library/drive.googleapis.com).
3. Open [Google Auth platform](https://console.cloud.google.com/auth/overview), choose **Get started** and fill in the form. For **Audience**, choose **Internal**.
4. Open [Clients](https://console.cloud.google.com/auth/clients), then choose **Create client > Desktop app > Create**.
5. Copy the **client ID** and **client secret**.

**Then link it in the app.**

1. Open **Settings** and find **Gmail, Google Classroom and Google Docs**.
2. Paste in the client ID and client secret, then choose **Connect Google**.
3. Sign in and tick every box.

Can't choose **Internal**? Choose **External** and add your own address under **Test users**. Google will then ask you to sign in again every 7 days.

Don't want to link email? Skip this step and use **Paste an email** instead.

### 6. Put it on your phone

There’s nothing to download on a phone. The app on your computer gives you your own private link, so nobody else can open your copy.

1. Connect your phone to the same Wi-Fi as your computer.
2. On the computer, open **Settings > Your phone** and choose **Turn on phone access**. If Windows asks, choose **Allow**.
3. Point your phone's camera at the code and open the link.
4. Add it to your home screen:
   - **iPhone:** in Safari, tap **Share**, then **Add to Home Screen**.
   - **Android:** in Chrome, open the menu, then tap **Add to Home screen**.

Your phone works through your computer, so the computer must be on, with the app opened once since it started. Only use Wi-Fi you trust, and keep the code private.

## Use it every day

1. Open the app. It collects new emails and handed-in work while it's open.
2. Read each draft and change anything you like.
3. Choose **Send reply** or **Approve**. Choose **Reject** to throw it away.

To make a worksheet or quiz, open **Create work**. You can drop in Word, PowerPoint, PDF or text documents for it to follow.

## Good to know

- **Your information stays on your computer.** Everyone who downloads the app has their own separate copy.
- **ChatGPT sees the emails and work it's asked to handle.** Known names are swapped out first. [More about privacy](docs/privacy.md)
- **It can make mistakes.** Read everything before you approve it, and don't rely on it to spot welfare concerns.
- **It uses your ChatGPT plan's limits.** If you reach them, drafts wait until they reset.
- **Get your school's permission** before you add real students.

## If something goes wrong

| Problem | What to do |
|---|---|
| The phone can't connect | Check that the computer is on, the app is open and both use the same Wi-Fi. Then scan the code again. |
| Google says the app is blocked | Ask IT to [mark the client ID as trusted](docs/privacy.md#what-the-app-asks-google-for). |
| A document has no text | It may be a scan or photo. Paste the text instead. |
| You want to start again | Choose **Settings > Delete everything**. |

[See how the agents work together (PDF)](docs/agent-workflow.pdf)

This is a prototype. It reads PDFs with [PDF.js](https://mozilla.github.io/pdf.js/) by Mozilla ([licence](docs/pdfjs-license.txt)).
