const moment = require('moment-timezone');
const QRCode = require('qrcode');

const idOf = (value) => String((value && value._id) || value || '');
const pick = (users, id) => users.get(idOf(id));

/** Build signature slots from the approval plan saved on the document, never from fixed job titles. */
const approvalSlots = (doc, users, caption = 'Disetujui oleh', action = 'Disetujui') => {
  const plan = doc.approvalPlan || [];
  const approvals = doc.approvals || [];
  if (!plan.length) {
    return approvals.map((approval) => {
      const user = pick(users, approval.by);
      return { caption, action, name: user && user.name, title: user && user.title, at: approval.at };
    });
  }
  return plan.flatMap((level, index) => {
    const roles = level.mode === 'ALL' && level.roles && level.roles.length ? level.roles : [null];
    return roles.map((role) => {
      const approval = approvals.find((row) => row.level === index && (!role || idOf(row.role) === idOf(role.role)));
      const user = approval && pick(users, approval.by);
      return {
        caption,
        action,
        name: user && user.name,
        title: (role && role.name) || level.name || (user && user.title),
        at: approval && approval.at,
      };
    });
  });
};

/** A QR carries the recorded document, action, actor, title and local timestamp. Pending slots remain blank. */
const withSignatureQrs = async (number, people) =>
  Promise.all(
    people.map(async (person) => {
      if (!person.at || !person.name) return person;
      const at = moment.tz(person.at, 'Asia/Jakarta').locale('id').format('D MMM YYYY, HH:mm [WIB]');
      const content = [number, person.action || person.caption, person.name, person.title || '-', at].join('\n');
      const qr = await QRCode.toDataURL(content, { errorCorrectionLevel: 'M', margin: 1, width: 256 });
      return { ...person, qr };
    })
  );

module.exports = { approvalSlots, withSignatureQrs };
