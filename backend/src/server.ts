import { ConfigError, loadConfig } from './config/env.js';
import { createApp } from './app.js';
import { createLogger } from './logger.js';

function main(): void {
  let config;
  try {
    config = loadConfig();
  } catch (error) {
    if (error instanceof ConfigError) {
      process.stderr.write(`${error.message}\n`);
      process.exit(1);
    }
    throw error;
  }

  const logger = createLogger(config);
  const app = createApp({ config, logger });

  const server = app.listen(config.BACKEND_PORT, () => {
    logger.info({ port: config.BACKEND_PORT, env: config.NODE_ENV }, 'CloudJudge backend đã khởi động');
  });

  // Graceful shutdown: Kubernetes gửi SIGTERM trước khi dừng Pod
  const shutdown = (signal: NodeJS.Signals): void => {
    logger.info({ signal }, 'Đang dừng server...');
    server.close((err) => {
      if (err) {
        logger.error({ err }, 'Lỗi khi dừng server');
        process.exit(1);
      }
      process.exit(0);
    });
    setTimeout(() => {
      logger.warn('Quá thời gian dừng, buộc thoát');
      process.exit(1);
    }, 10_000).unref();
  };

  process.on('SIGTERM', shutdown);
  process.on('SIGINT', shutdown);
}

main();
