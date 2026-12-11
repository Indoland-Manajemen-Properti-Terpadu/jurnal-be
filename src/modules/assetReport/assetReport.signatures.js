/**
 * The signature blocks of a berita acara: who made it and who approved it (or who still has to). Pure (no mongoose),
 * so the screen and the PDF show the same blocks and it can be unit tested. Approving takes an uploaded signature
 * image (the maker's too); a signed block also carries the time of the signing as an electronic stamp, and a
 * block that waits is left empty.
 */

const nameOf = (user) => (user && typeof user === 'object' ? user.name || user.email : user) || '-';

const idOf = (value) => String((value && (value._id || value.id)) || value);

const imageOf = (media) =>
  media && media.filePath ? { id: idOf(media), filePath: media.filePath, mimeType: media.mimeType } : undefined;

/**
 * @param {Object} report - the JSON of the report (`createdBy`, `approvals[].by` expanded to `{ name, email }`,
 *   `makerSignature` and `approvalSignatures[].media` expanded to the file)
 * @returns {Array<{title: string, name: string|null, role: string, signedAt: string|null, state: 'signed'|'waiting'|'rejected', note?: string, image?: {id: string, filePath: string, mimeType: string}}>}
 *   `image` is the signature the person uploaded
 */
const buildSignatures = (report) => {
  const maker = {
    title: 'Dibuat oleh',
    name: nameOf(report.createdBy),
    role: 'Pengaju',
    signedAt: report.createdAt,
    state: 'signed',
    image: imageOf(report.makerSignature),
  };

  if (report.status === 'REJECTED') {
    return [
      maker,
      {
        title: 'Ditolak oleh',
        name: nameOf(report.rejectedBy),
        role: 'Penyetuju',
        signedAt: report.rejectedAt || null,
        state: 'rejected',
        note: report.rejectionReason,
      },
    ];
  }

  const plan = report.approvalPlan || [];
  const approvals = report.approvals || [];
  const blocks = plan.flatMap((level, index) => {
    const title = plan.length > 1 ? `Disetujui oleh (${level.name || `Tingkat ${index + 1}`})` : 'Disetujui oleh';
    const roleName = (roleId) => (level.roles.find((r) => idOf(r.role) === idOf(roleId)) || {}).name;
    const given = approvals.filter((a) => a.level === index);
    if (given.length === 0) {
      return [
        {
          title,
          name: null,
          role:
            level.roles
              .map((r) => r.name)
              .filter(Boolean)
              .join(' / ') || 'Penyetuju',
          signedAt: null,
          state: 'waiting',
        },
      ];
    }
    return given.map((a) => {
      const uploaded = (report.approvalSignatures || []).find((x) => x.level === a.level && idOf(x.by) === idOf(a.by));
      return {
        title,
        name: nameOf(a.by),
        role: roleName(a.role) || 'Penyetuju',
        signedAt: a.at,
        state: 'signed',
        note: a.note || undefined,
        image: imageOf(uploaded && uploaded.media),
      };
    });
  });
  return [maker, ...blocks];
};

module.exports = { buildSignatures };
