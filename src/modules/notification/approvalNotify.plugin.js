const logger = require('../../config/logger');
const { ACCESS_ROLE_DEFAULT } = require('../../constant/roles');
const { APPROVAL_EVENT, approvalEvent } = require('./approvalNotify.events');

const idOf = (value) => String((value && (value._id || value.id)) || value);

/**
 * Notify people when a document of the approval engine (see `approvalFields`) changes approval state:
 * the roles of the waiting level when it needs them, its maker when it is approved or rejected.
 * Super Admin can fill any open role (see `openRoleFor`), so they are notified too.
 * Rights are not checked here: the link only opens a page the API protects as usual.
 * @param {Object} schema
 * @param {{label: string, numberField: string, link: function(Object): string}} options
 */
const approvalNotifyPlugin = (schema, { label, numberField, link }) => {
  schema.pre('save', function recordApprovalChange(next) {
    this.$locals.approvalChange = {
      stageModified: this.isModified('approvalStage'),
      rejectedModified: this.isModified('rejectedAt'),
    };
    next();
  });

  schema.post('save', async (doc) => {
    try {
      const event = approvalEvent({
        ...doc.$locals.approvalChange,
        approvalStage: doc.approvalStage,
        approvals: doc.approvals,
      });
      if (!event) return;
      // required here: the models load before the notification service and the user model
      const { User, AccessRole } = require('../../models'); // eslint-disable-line global-require
      const { sendNotification } = require('./notification.service'); // eslint-disable-line global-require

      const name = `${label} ${doc[numberField] || ''}`.trim();
      const base = {
        site: doc.site,
        type: 'approval',
        link: link(doc),
      };
      const maker = doc.createdBy && idOf(doc.createdBy);

      if (event === APPROVAL_EVENT.SUBMITTED) {
        const roles = doc.approvalPlan[doc.approvalStage].roles.map((r) => r.role);
        const superAdminRoles = await AccessRole.find({ isDefault: true, name: ACCESS_ROLE_DEFAULT.SUPERADMIN }).select(
          '_id'
        );
        const users = await User.find({
          site: doc.site,
          isActive: { $ne: false },
          $or: [{ accessRole: { $in: [...roles, ...superAdminRoles.map((r) => r._id)] } }, { role: 'superadmin' }],
        }).select('_id');
        await Promise.all(
          users
            .filter((u) => idOf(u) !== maker)
            .map((u) => sendNotification({ ...base, user: u._id, title: 'Menunggu persetujuan Anda', message: name }))
        );
      } else if (maker) {
        const rejected = event === APPROVAL_EVENT.REJECTED;
        await sendNotification({
          ...base,
          user: maker,
          title: rejected ? `${label} ditolak` : `${label} disetujui`,
          message: rejected && doc.rejectionReason ? `${name}: ${doc.rejectionReason}` : name,
        });
      }
    } catch (error) {
      logger.error(`approval notification failed: ${error.message}`);
    }
  });
};

module.exports = { approvalNotifyPlugin };
