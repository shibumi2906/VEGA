import { initializeServerSecrets, serverConfig } from './config.js';
serverConfig();
initializeServerSecrets();
console.log('Server secrets initialized; existing keys preserved. Back up var/dev securely.');
