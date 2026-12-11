const moment = require('moment-timezone');
const QRCode = require('qrcode');
const config = require('../../config/config');
const { createProof } = require('./purchase.signatureProof');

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
        title:
          (role && role.name) || (level.name === 'Persetujuan' && user && user.title) || level.name || (user && user.title),
        at: approval && approval.at,
      };
    });
  });
};

/** A QR opens the public verification page; pending slots remain blank. */
const withSignatureQrs = async (number, people, { baseUrl = config.appBaseUrl, logo, document } = {}) =>
  Promise.all(
    people.map(async (person) => {
      if (!person.at || !person.name) return person;
      const at = moment.tz(person.at, 'Asia/Jakarta').locale('id').format('D MMM YYYY, HH:mm [WIB]');
      const origin = baseUrl || (config.env === 'production' ? '' : 'http://localhost:5173');
      if (!origin) throw new Error('APP_BASE_URL wajib diatur untuk QR verifikasi dokumen pembelian');
      const proof = createProof(
        { number, action: person.action || person.caption, name: person.name, title: person.title || '', at, document },
        config.jwt.secret
      );
      const verificationUrl = `${origin.replace(/\/+$/, '')}/verify/purchase-signature/${proof}`;
      const qrLogo = /^data:image\/(png|jpeg|webp);base64,/i.test(logo || '') ? logo : null;
      const qr = await QRCode.toDataURL(verificationUrl, {
        errorCorrectionLevel: qrLogo ? 'H' : 'M',
        margin: 1,
        width: 256,
      });
      return { ...person, qr, qrLogo, verificationUrl };
    })
  );

module.exports = { approvalSlots, withSignatureQrs };
