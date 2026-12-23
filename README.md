# TRI SERIES
Files: index.html, server.js, assets/css/styles.css, assets/js/app.js.
Needs Node 20.6+ and MongoDB (local or Atlas).

    npm install
    cp .env.example .env    # Windows: copy .env.example .env
    npm start               # http://localhost:3000

Logins: saiyam, arjun, donvan, rahul. Initial password: 1234 (change before sharing the link).
Deploy as one Node web service (e.g. Render): build `npm install`, start `node server.js`,
set MONGODB_URI and JWT_SECRET. Run exactly one instance: live auction state is in memory.
