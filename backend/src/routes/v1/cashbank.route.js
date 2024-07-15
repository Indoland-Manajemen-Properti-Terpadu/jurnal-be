const express = require('express');

const router = express.Router();

router.route('/import/reconciliation').get(
  () =>
    function () {
      console.log('reconciliation');
    }
);

module.exports = router;
