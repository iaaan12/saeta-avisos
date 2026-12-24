import { assertSafeTestDatabaseUrl } from '../security/test-database.js';

process.env.DATABASE_URL = assertSafeTestDatabaseUrl();
process.env.NODE_ENV = 'test';

