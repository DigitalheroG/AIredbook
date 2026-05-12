import express from 'express';
import cors from 'cors';
import path from 'path';
import fs from 'fs';
import { config } from './config';
import { runRuntimeMigrations } from './lib/migrate-runtime';
import { seedCatalogForAllUsers } from './lib/seed-catalog';
import { authMiddleware } from './middleware/auth.middleware';
import { errorMiddleware } from './middleware/error.middleware';
import userRoute from './routes/user.route';
import postRoute from './routes/post.route';
import uploadRoute from './routes/upload.route';
import dashboardRoute from './routes/dashboard.route';
import workflowRoute from './routes/workflow.route';
import webhookRoute from './routes/webhook.route';
import notesRoute from './routes/notes.route';
import accountsRoute, { downloadRouter } from './routes/accounts.route';
import aiModelRoute from './routes/ai-model.route';
import aiProviderRoute from './routes/ai-provider.route';
import paymentsRoute from './routes/payments.route';
import playwrightRoute from './routes/playwright.route';
import publishRoute from './routes/publish.route';
import crawlerRoute from './routes/crawler.route';
import autoAcquireRoute from './routes/auto-acquire.route';
import replyCommentsRoute from './routes/reply-comments.route';
import videoGeneratorRoute from './routes/video-generator.route';
import pixelleRoute from './routes/pixelle.route';
import remoteBrowserRoute from './routes/remote-browser.route';

const app = express();

// Middleware
app.use(cors());
app.use(express.json());
app.use(express.urlencoded({ extended: true }));

// Static files for uploads
app.use('/uploads', express.static(path.resolve(config.uploadDir)));

// Public routes
app.use('/api/user', userRoute);
app.use('/api/accounts/download', downloadRouter);  // 一次性 dlToken 下载，无需登录

// Protected routes
app.use('/api/post', authMiddleware, postRoute);
app.use('/api/upload', authMiddleware, uploadRoute);
app.use('/api/dashboard', authMiddleware, dashboardRoute);
app.use('/api/workflow', authMiddleware, workflowRoute);
app.use('/api/webhook', webhookRoute);
app.use('/api/notes', authMiddleware, notesRoute);
app.use('/api/accounts', authMiddleware, accountsRoute);
app.use('/api/ai-model', authMiddleware, aiModelRoute);
app.use('/api/ai-provider', authMiddleware, aiProviderRoute);
app.use('/api/payments', authMiddleware, paymentsRoute);
app.use('/api/playwright', authMiddleware, playwrightRoute);
app.use('/api/publish', authMiddleware, publishRoute);
app.use('/api/crawler', authMiddleware, crawlerRoute);
app.use('/api/auto-acquire', authMiddleware, autoAcquireRoute);
app.use('/api/reply-comments', authMiddleware, replyCommentsRoute);
app.use('/api/video-generator', authMiddleware, videoGeneratorRoute);
app.use('/api/pixelle', authMiddleware, pixelleRoute);
app.use('/api/remote-browser', authMiddleware, remoteBrowserRoute);

// Static frontend (Vite build output)
const webDistDir =
  process.env.WEB_DIST_DIR ||
  path.resolve(__dirname, '../../../web/dist');

if (fs.existsSync(webDistDir)) {
  app.use(express.static(webDistDir));
  app.use((req, res, next) => {
    if (req.method !== 'GET') return next();
    if (req.path.startsWith('/api/') || req.path.startsWith('/uploads/')) return next();
    const indexPath = path.join(webDistDir, 'index.html');
    if (fs.existsSync(indexPath)) {
      res.sendFile(indexPath);
    } else {
      next();
    }
  });
}

// Error handler
app.use(errorMiddleware);

const host = process.env.HOST || '127.0.0.1';
runRuntimeMigrations()
  .then(() => seedCatalogForAllUsers())
  .finally(() => {
    app.listen(config.port, host, () => {
      console.log(`Server running on http://${host}:${config.port}`);
    });
  });
