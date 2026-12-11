const logger = require('../../config/logger');
const { ACCESS_ROLE_DEFAULT } = require('../../constant/roles');
const { APPROVAL_EVENT, approvalEvent } = require('./approvalNotify.events');
const { eligibleApprovalRecipients } = require('./approvalNotify.recipients');

const idOf = (value) => String((value && (value._id || value.id)) || value);

const eventActor = (doc) => {
  if (doc.rejectedBy) return doc.rejectedBy;
  const approvals = doc.approvals || [];
  const lastApproval = approvals[approvals.length - 1];
  return (lastApproval && lastApproval.by) || doc.createdBy || null;
};

/**
 * Notify people when a document of the approval engine (see `approvalFields`) changes approval state:
 * the roles of the waiting level when it needs them, its maker when it is approved or rejected.
 * Super Admin can fill any open role (see `openRoleFor`), so they are notified too.
 * Rights are not checked here: the link only opens a page the API protects as usual.
 * @param {Object} schema
 * @param {{label: string, numberField: string, link: function(Object): string}} options
 */
const approvalNotifyPlugin = (
  schema,
  {
    label,
    numberField,
    link,
    when = () => true,
    resolveEvent = (_doc, changes) => approvalEvent(changes),
    actorForEvent = eventActor,
  }
) => {
  schema.pre('save', function recordApprovalChange(next) {
    this.$locals.approvalChange = {
      stageModified: this.isModified('approvalStage'),
      rejectedModified: this.isModified('rejectedAt'),
      expenseStageModified: this.isModified('expenseStage'),
    };
    next();
  });

  schema.post('save', async (doc) => {
    try {
      if (!when(doc)) return;
      const event = resolveEvent(doc, {
        ...doc.$locals.approvalChange,
        approvalStage: doc.approvalStage,
        approvals: doc.approvals,
      });
      if (!event) return;
      // required here: the models load before the notification service and the user model
      const { User, AccessRole } = require('../../models'); // eslint-disable-line global-require
      const { sendNotification } = require('./notification.service'); // eslint-disable-line global-require
      const settingService = require('../setting/setting.service'); // eslint-disable-line global-require

      const name = `${label} ${doc[numberField] || ''}`.trim();
      const site = idOf(doc.site);
      const from = actorForEvent(doc, event);
      const base = {
        site,
        type: 'approval',
        link: link(doc),
      };
      const maker = doc.createdBy && idOf(doc.createdBy);

      if (event === APPROVAL_EVENT.SUBMITTED) {
        const level = doc.approvalPlan && doc.approvalPlan[doc.approvalStage];
        if (!level) return;
        const [superAdminRoles, setting] = await Promise.all([
          AccessRole.find({ isDefault: true, name: ACCESS_ROLE_DEFAULT.SUPERADMIN })
            .setOptions({ autopopulate: false })
            .select('_id'),
          settingService.getGeneralSetting(site, { createIfMissing: false }),
        ]);
        const candidateRoleIds = [...level.roles.map((role) => role.role), ...superAdminRoles.map((role) => role._id)];
        const roleBranches = candidateRoleIds.length ? [{ accessRole: { $in: candidateRoleIds } }] : [];
        const users = await User.find({
          site,
          isActive: { $ne: false },
          $or: [...roleBranches, { role: 'superadmin' }],
        })
          .setOptions({ autopopulate: false })
          .select('_id site role accessRole isActive')
          .populate({ path: 'accessRole', select: '_id name isDefault' });
        const recipients = eligibleApprovalRecipients(doc, users, from, {
          segregation: Boolean(setting && setting.purchaseSegregationOfDuties),
        });
        await Promise.all(
          recipients.map((user) =>
            sendNotification({
              ...base,
              from,
              user: user._id,
              title: 'Menunggu persetujuan Anda',
              message: name,
            })
          )
        );
      } else if (maker) {
        const recipient = await User.findOne({ _id: maker, site, isActive: { $ne: false } })
          .setOptions({ autopopulate: false })
          .select('_id');
        if (!recipient) return;
        const rejected = event === APPROVAL_EVENT.REJECTED;
        const returned = event === APPROVAL_EVENT.RETURNED;
        let title = `${label} disetujui`;
        let message = name;
        if (returned) {
          title = `${label} dikembalikan ke pengaju`;
          if (doc.expenseReturnNote) message = `${name}: ${doc.expenseReturnNote}`;
        } else if (rejected) {
          title = `${label} ditolak`;
          if (doc.rejectionReason) message = `${name}: ${doc.rejectionReason}`;
        }
        await sendNotification({
          ...base,
          from,
          user: recipient._id,
          title,
          message,
        });
      }
    } catch (error) {
      logger.error(`approval notification failed: ${error.message}`);
    }
  });
};

module.exports = { approvalNotifyPlugin };
