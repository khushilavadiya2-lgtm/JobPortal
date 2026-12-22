# Job Portal — Bun only

Flow: **Register → Login → Dashboard**. Stack: Bun (`Bun.serve`, `bun:sqlite`, `Bun.password`) + custom CSS. No PHP, no packages.

```bash
bun run dev      # http://localhost:3000   (PORT=4000 bun run dev to change)
```

## Features
- Seeker: dashboard search, skill-match %, recommended jobs, resume upload (PDF/DOCX, 2 MB, up to 5), apply with chosen resume, My Applications, Upcoming Interviews (accept / request reschedule)
- Recruiter: jobs CRUD, drag & drop candidate pipeline, resume download, schedule interviews, interviews list
- Admin: approve recruiters, block/delete users, manage jobs

Demo logins: admin@portal.test / admin123 · recruiter@portal.test / recruiter123 · seeker@portal.test / seeker123
(Extra recruiters: hr@brightpath.test, hr@cloudnest.test — password recruiter123)

Resumes are saved in `data/resumes/` (outside `public`), downloadable only by the owner, the recruiter who received the application, or admin.
