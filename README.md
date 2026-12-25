# WA Task Tracker

A small task tracker with roles and WhatsApp notifications, built on MongoDB, Express, React and Node.

- **Super admin** comes from `.env`. Admins can create more **admins** and **users**.
- Admins assign tasks (title, description, priority, deadline) to admins or users.
- **WhatsApp messages** are sent when:
  - a task is assigned (to the assignee)
  - a task is completed (to the person who assigned it and to all admins)
  - a task is past its deadline (to the assignee and the assigner, **every 24h** until it's done)
  - a task is reopened (to the assignee)
- The assignee marks a task done on the website. Only an admin can reopen it.

> [!WARNING]
> WhatsApp sending uses **Baileys**, an unofficial WhatsApp Web client. It is free, but it is against WhatsApp's terms and the number **can be banned**. Use a **spare number**, never your personal one.

---

## Run locally

Requires **Node.js 20+** and a **MongoDB Atlas** database (the free M0 tier is enough).

```bash
npm install
cp .env.example .env      # then fill in MONGODB_URI, SUPERADMIN_*, JWT_SECRET
npm run build
npm start                 # http://localhost:3000
```

For development with hot reload, run `npm run server:dev` and `npm run dev` in two terminals, then open http://localhost:5173.

With `DEV_MODE=true` (the default in `.env.example`), WhatsApp messages are printed in the server console instead of being sent. This lets you test every flow without a phone. Set `DEV_MODE=false` and link a number on the **WhatsApp** page to send real messages.

### Atlas setup (one time)
1. Create a free M0 cluster.
2. Under **Database Access**, add a database user with a strong password.
3. Under **Network Access**, allow `0.0.0.0/0` (Render's free plan has no fixed IP).
4. Go to **Connect → Drivers**, copy the connection string into `MONGODB_URI`, and add a database name, e.g. `/task_tracker`.

---

## Deploy on Render (free)

1. Push this repo to GitHub.
2. In Render, go to **New → Blueprint** and pick the repo. `render.yaml` sets everything up.
3. When asked, enter `MONGODB_URI`, `SUPERADMIN_EMAIL`, `SUPERADMIN_PASSWORD`, `SUPERADMIN_NAME` and `SUPERADMIN_PHONE`. `JWT_SECRET` is generated for you.
4. Open the site, sign in as the super admin, then go to **WhatsApp** and link your spare number with the 8-digit code.

**Free plan limits, and how this app handles them:**
| Limit | What happens |
|---|---|
| No persistent disk | Users, tasks **and the WhatsApp login session** are stored in MongoDB, so restarts don't require re-pairing. |
| Sleeps after ~15 min without visitors | While it's asleep, the WhatsApp connection is down and no reminders go out. Reminders that came due are sent as soon as it wakes. To keep it awake, set a free uptime monitor (UptimeRobot, cron-job.org) to open `https://<your-app>.onrender.com/health` every 10 min. |

Check Render's current free-tier terms, as they change from time to time.

---

## Project layout

```
src/
  index.js            Express API routes + startup
  auth.js             Sessions (HttpOnly cookie), bcrypt passwords, roles, login lockout, super admin sync
  models.js           Mongoose models: User, Task, Activity, GatewayState, AuthKey
  notify.js           WhatsApp message texts + who receives what
  reminders.js        Overdue check every 5 min, one reminder per task per 24h
  whatsapp.js         Baileys sender pool: pairing, rotation, anti-ban queue
  mongo-auth-state.js WhatsApp session stored in MongoDB
  store.js            Sender pool state + activity log
web/                  React app (Vite + Tailwind)
```

## API (all JSON, session cookie)

| Method | Path | Who |
|---|---|---|
| POST | `/api/auth/login` · `/api/auth/logout` | anyone |
| GET | `/api/auth/me` | signed in |
| POST | `/api/auth/change-password` | signed in (not super admin) |
| GET | `/api/tasks?scope=mine` | signed in |
| GET | `/api/tasks?scope=all` | admin |
| POST / PATCH / DELETE | `/api/tasks`, `/api/tasks/:id` | admin |
| POST | `/api/tasks/:id/complete` | the assignee only |
| POST | `/api/tasks/:id/reopen` | admin |
| GET / POST / PATCH / DELETE | `/api/users`, `/api/users/:id` | admin (super admin is read-only) |
| GET / POST / PATCH / DELETE | `/api/whatsapp/...` | admin |
| GET | `/api/activity` | admin |

---

## Credits

Built on [OpenWA-OTP](https://github.com/UmangSattawan/OpenWA-OTP) by UmangSattawan (MIT). Its WhatsApp sender pool, pairing and anti-ban queue are reused here. The OTP features were removed.

## License

[MIT](./LICENSE)
