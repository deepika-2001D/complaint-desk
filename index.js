require('dotenv').config();
process.on('unhandledRejection', e => console.error('Ignored error:', e.message));
require('./admin')();
require('./sms')();
require('./bot')().catch(console.error);
