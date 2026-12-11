const httpStatus = require('http-status');
const ApiError = require('../../utils/ApiError');
const { Warehouse } = require('../warehouse/warehouse.model');
const { Product } = require('../product/product.model');
const { frozenBy } = require('../stock/stock.freeze');
const stockTransferService = require('../stock/stockTransfer.service');

/**
 * Development only: submit a real stock transfer (1 unit between two warehouses of the site) with no maker, so the
 * real approval flow sends "Menunggu persetujuan Anda" to the approvers, the caller included, and the notification
 * opens a real detail page with the Setujui / Tolak buttons. Rejecting it changes no data; approving it moves 1 unit.
 * @param {Object} user - `req.user`
 */
const submitSampleForApproval = async (user) => {
  // `user.site` may be populated: the services want the plain id (as `req.site.id` in the routes)
  const site = String((user.site && (user.site._id || user.site.id)) || user.site);
  const all = await Warehouse.find({ site, deleted: false });
  // a warehouse that is being counted (stock opname) refuses stock movements
  const frozen = await Promise.all(all.map((w) => frozenBy(site, w.id)));
  const warehouses = all.filter((w, i) => !frozen[i]).slice(0, 2);
  const product = await Product.findOne({ site, deleted: false, 'inventoryInfo.isTracked': true });
  if (warehouses.length < 2 || !product) {
    throw new ApiError(
      httpStatus.BAD_REQUEST,
      'Data uji butuh minimal 2 gudang yang tidak sedang diopname dan 1 produk yang stoknya dilacak'
    );
  }
  return stockTransferService.createTransfer(
    {
      transactionDate: new Date(),
      fromWarehouse: warehouses[0].id,
      toWarehouse: warehouses[1].id,
      items: [{ product: product.id, quantity: 1 }],
      memo: 'Data uji notifikasi',
    },
    site,
    undefined
  );
};

module.exports = { submitSampleForApproval };
