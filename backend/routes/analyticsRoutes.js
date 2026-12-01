import express from 'express';
import {
  getAnalyticsMeta,
  getRankings,
  getPublicRankings,
  getClubDetail,
  compareClubs,
  exportRankingsCsv,
  exportReportPdf
} from '../controllers/analyticsController.js';
import { verifyToken, requireRoles, ROLES } from '../middleware/authMiddleware.js';

const router = express.Router();

// Everything here needs a signed-in user; the deep analytics are further
// restricted to admins and club leaders.
router.use(verifyToken);

router.get('/meta', getAnalyticsMeta);
router.get('/public', getPublicRankings);

const MANAGE = requireRoles(ROLES.ADMIN, ROLES.CLUB_LEADER);

router.get('/rankings', MANAGE, getRankings);
router.get('/clubs/compare', MANAGE, compareClubs);
router.get('/clubs/:id', MANAGE, getClubDetail);
router.get('/export/csv', MANAGE, exportRankingsCsv);
router.get('/export/pdf', MANAGE, exportReportPdf);

export default router;
