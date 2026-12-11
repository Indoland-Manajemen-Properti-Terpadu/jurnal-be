const express = require('express');
const validate = require('../../middlewares/validate');
const siteValidation = require('../../validations/site.validation');
const siteController = require('../../controllers/site.controller');
const apiTokenAuth = require('../../middlewares/apiTokenAuth');

const router = express.Router();

router.use(apiTokenAuth({ requireSite: false }));

router
  .route('/')
  .post(validate(siteValidation.createSite), siteController.createSite)
  .get(validate(siteValidation.getSites), siteController.getSites);

router
  .route('/:siteId')
  .get(siteController.getSiteById)
  .delete(validate(siteValidation.deleteSite), siteController.deleteSite);

router.route('/get/by-token').get(siteController.getSiteByToken);

module.exports = router;

/**
 * @swagger
 * tags:
 *   name: Site
 *   description: Site management and retrieval
 */

/**
 * @swagger
 * /site:
 *   post:
 *     summary: Create a site
 *     description: Only admins can create other users.
 *     tags: [Site]
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required:
 *               - name
 *             properties:
 *               name:
 *                 type: string
 *               accessKey:
 *                 type: string
 *             example:
 *               name: fake name
 *               accessKey: 1738sakjd871hjasgdwiue37198^532
 *     responses:
 *       "201":
 *         description: Created
 *         content:
 *           application/json:
 *             schema:
 *                $ref: '#/components/schemas/Site'
 *       "400":
 *         $ref: '#/components/responses/DuplicateAccessKey'
 *       "403":
 *         $ref: '#/components/responses/Forbidden'
 */
