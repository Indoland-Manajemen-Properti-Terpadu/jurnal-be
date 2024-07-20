const mongoose = require('mongoose');
const { toJSON, paginate, autoPopulate } = require('./plugins');

const unitSchema = mongoose.Schema(
  {
    name: {
      type: String,
      required: true,
      trim: true,
    },
    site: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Site',
      autopopulate: true,
    },
    tenant: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Tenant',
      autopopulate: true,
    },
    size: {
      type: Number,
      trim: true,
    },
    currentTransformer: {
      type: Number,
      trim: true,
    },
    noElectricMeter: {
      type: String,
      trim: true,
    },
    noWaterMeter: {
      type: String,
      trim: true,
    },
    barcodeElectric: {
      type: String,
      trim: true,
    },
    barcodeWater: {
      type: String,
      trim: true,
    },
    electricCapacity: {
      type: Number,
      trim: true,
    },
    electricFirstUsage: {
      type: Number,
      trim: true,
    },
    electricLastUsage: {
      type: Number,
      trim: true,
    },
    waterFirstUsage: {
      type: Number,
      trim: true,
    },
    waterLastUsage: {
      type: Number,
      trim: true,
    },
  },
  {
    timestamps: true,
  }
);

// add plugin that converts mongoose to json
unitSchema.plugin(toJSON);
unitSchema.plugin(paginate);
unitSchema.plugin(autoPopulate);

/**
 * @typedef Site
 */

unitSchema.pre('save', function (next) {
  const unit = this;
  if (!unit.barcode_electric) {
    unit.barcode_electric = 'https://api.qrserver.com/v1/create-qr-code/?size=1000x1000&data=' + '/insert-water/' + unit.id;
  }
  next();
});

const Unit = mongoose.model('Unit', unitSchema);

module.exports = { Unit, unitSchema };
