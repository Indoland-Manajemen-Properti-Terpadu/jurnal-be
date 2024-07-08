const mongoose = require('mongoose');
const { toJSON } = require('./plugins');

const { String } = mongoose.Schema.Types;

const methodEnum = ['POST', 'GET', 'PUT', 'DELETE'];

const menuSchema = mongoose.Schema(
  {
    name: {
      type: String,
      required: true,
      trim: true,
    },
    route: {
      type: String,
      required: true,
      trim: true,
    },
    method: {
      type: String,
      enum: methodEnum,
      required: true,
    },
  },
  {
    timestamps: true,
  }
);

// add plugin that converts mongoose to json
menuSchema.plugin(toJSON);

/**
 * @typedef Menu
 */
const Menu = mongoose.model('Menu', menuSchema);

module.exports = { Menu, menuSchema };
