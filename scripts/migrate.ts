import { getDatabase } from '#lib/server/db/index.js';

getDatabase();
process.stdout.write('Maxer database migrations are up to date.\n');
