# Connect Gmail, Google Classroom and Google Docs

You do this once. You need a Google Workspace account, and you must have finished step 5 of the README first. If your school has an IT team, send them this page: they can do steps 1 to 4 and give you the two codes.

## 1. Create a project

1. Open [console.cloud.google.com](https://console.cloud.google.com) and sign in with your school account.
2. At the top, open the project list and choose **New project**. Call it `Your Job For You` and create it.

If this is blocked, your school doesn't allow staff to create projects. Ask IT to do it.

## 2. Turn on the three services

Open each link, check your new project is selected at the top, and choose **Enable**.

- [Gmail](https://console.cloud.google.com/apis/library/gmail.googleapis.com)
- [Google Classroom](https://console.cloud.google.com/apis/library/classroom.googleapis.com)
- [Google Drive](https://console.cloud.google.com/apis/library/drive.googleapis.com)

## 3. Describe the app

1. Open [Google Auth platform](https://console.cloud.google.com/auth/overview) and choose **Get started**.
2. Enter the name `Your Job For You` and your email address.
3. For **Audience**, choose **Internal**. Finish the form.

**Can't choose Internal?** That happens with personal Gmail accounts. Choose **External**, then under **Audience > Test users** add your own address. Google will warn you that the app is unverified, and you will have to reconnect every 7 days.

## 4. Get the two codes

1. Open [Clients](https://console.cloud.google.com/auth/clients) and choose **Create client**.
2. For the type, choose **Desktop app**, then **Create**.
3. Copy the **Client ID** and the **Client secret**.

## 5. Connect

1. In the app, open **Settings** and find **Gmail, Google Classroom and Google Docs**.
2. Paste both codes and choose **Save codes**.
3. Choose **Connect Google**, sign in, and leave every box ticked.

New emails and work now arrive every 10 minutes while the app is open.

## For IT: what it asks for

| Permission | Why |
|---|---|
| `gmail.readonly` | Read unread inbox messages. The app opens only those from people listed in `students.csv` and `staff.csv` |
| `gmail.send` | Send a reply after the user approves it |
| `classroom.courses.readonly`, `classroom.rosters.readonly`, `classroom.coursework.students.readonly` | Find work handed in to the user's own classes |
| `drive.readonly` | Read the Google Docs that students attach |
| `drive.file` | Save approved documents |

If sign-in is blocked, open the Admin console, go to **Security > Access and data control > API controls**, and mark this client ID as **Trusted**.

## Good to know

- Only emails from the last 7 days that are still unread are collected.
- To check who an email is from, the app looks at the sender of every unread message. It opens the rest only if the sender is a parent, student or member of staff in your files.
- Handwritten work, PDFs and Word files can't be read yet.
- Marks can't be written into Classroom, because Google only lets the app that created an assignment do that. Download the markbook from **History** instead.
