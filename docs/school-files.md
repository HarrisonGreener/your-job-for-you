# Your school's files

**Settings > Set up my school** creates these in `school/real`. Open the `.csv` files in Excel or Google Sheets, keep the first row, and save as CSV. Look in `school/sample` for filled-in examples. Write dates like `2027-02-14`.

Start with the first two. The rest can wait: an agent with an empty file simply has nothing to do.

| File | What goes in it |
|---|---|
| `students.csv` | One row per student. `parent_email` and `student_email` decide which emails are collected. `target`, `latest` and `previous` are percentages. `entered` is `yes` once the exam entry is made |
| `rubrics.json` | Your exam board's marking criteria. `match` holds words from the course name, so the right criteria are found |
| `voice.md` | How you like to sign off and sound |
| `knowledge/` | Put your handbook, policies and syllabus notes here as `.txt` or `.md`. Agents quote from these, so the more you add, the fewer gaps they have. Leave personal information out |
| `staff.csv` | Department staff and their `email`, last visit and development focus |
| `deadlines.csv` | Exam and coursework dates, with an owner |
| `curriculum.csv` | Units. Put `needed` or `review` in `status` to have one written |
| `cover.csv` | Lessons that need cover |
| `moderation.csv` | Scripts marked by two teachers |
| `budget.csv` | Budget lines and spending |
| `events.csv` | Trips, competitions and clubs |
| `notes.csv` | Items for the next meeting |

Changes are picked up straight away.
