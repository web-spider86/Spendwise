import { createApp } from './app.js';
import { getDb } from './db/database.js';
import { startRecurringJob } from './services/recurring.js';

const PORT = Number(process.env.PORT) || 4000;

const db = getDb();
startRecurringJob(db);

const app = createApp();
app.listen(PORT, () => {
  console.log(`SpendWise API server running on http://localhost:${PORT}`);
});
