const mongoose = require('mongoose');
const { toJSON } = require('./plugins');

const appRouteSchema = mongoose.Schema(
  {
    method: {
      type: mongoose.Schema.Types.String,
      required: true,
    },
    path: {
      type: mongoose.Schema.Types.String,
      required: true,
    },
  },
  {
    timestamps: true,
  }
);

// add plugin that converts mongoose to json
appRouteSchema.plugin(toJSON);

/**
 * @typedef AppRoute
 */
const AppRoute = mongoose.model('AppRoute', appRouteSchema);

module.exports = { AppRoute, appRouteSchema };
