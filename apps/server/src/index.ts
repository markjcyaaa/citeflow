import { createServerApp } from './app';
import { loadConfig } from './config';

const config = loadConfig();
const { app, runtime } = createServerApp(config);
const server = app.listen(config.port, config.host, () => {
  console.log('CiteFlow server listening on http://' + config.host + ':' + config.port);
  console.log('Active providers: ' + runtime.defaultProviderIds.join(', '));
});

process.on('SIGINT', () => {
  server.close(() => process.exit(0));
});
