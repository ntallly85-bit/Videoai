import { Router } from 'express';
import * as ViewController from './view-controller';

const router = Router();

router.get('/', ViewController.renderHome);
router.get('/dashboard', ViewController.renderDashboard);
router.get('/ai-providers', ViewController.renderAiProviders);
router.get('/storyboard', ViewController.renderStoryboard);
router.get('/settings', ViewController.renderSettings);
router.get('/jobs', ViewController.renderDashboard);
router.get('/video-download', ViewController.renderVideoDownload);
router.get('/videos/:videoId', ViewController.renderWatch);
router.get('/jobs/:jobId', ViewController.renderJob);
router.get('/robots.txt', ViewController.renderRobots);
router.get('/sitemap.xml', ViewController.renderSitemap);
router.get('/og-image.svg', ViewController.renderOgImage);
router.get('/llms.txt', ViewController.renderLlmsTxt);
router.get('/llms-full.txt', ViewController.renderLlmsFullTxt);

export default router;
