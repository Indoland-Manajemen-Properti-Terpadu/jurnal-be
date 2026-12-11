const { buildSignatures } = require('../../../src/modules/assetReport/assetReport.signatures');

const person = (name) => ({ id: name, name, email: `${name.toLowerCase()}@example.id` });

const base = {
  number: 'BA/ASET/2026/10/0001',
  status: 'PENDING_APPROVAL',
  createdBy: person('Rina'),
  createdAt: '2026-10-21T03:00:00.000Z',
  approvalPlan: [{ name: 'Persetujuan', mode: 'ANY', roles: [{ role: 'role-cf', name: 'Chief Finance' }] }],
  approvals: [],
};

describe('buildSignatures', () => {
  test('a report that waits has the maker signed and the approver empty', () => {
    const [maker, approver] = buildSignatures(base);

    expect(maker).toMatchObject({ title: 'Dibuat oleh', name: 'Rina', state: 'signed' });
    expect(approver).toMatchObject({
      title: 'Disetujui oleh',
      name: null,
      role: 'Chief Finance',
      state: 'waiting',
      signedAt: null,
    });
  });

  test('an approved report carries the approver, the role they signed for and the time', () => {
    const report = {
      ...base,
      status: 'APPROVED',
      approvals: [{ level: 0, role: 'role-cf', by: person('Budi'), at: '2026-10-22T04:30:00.000Z', note: 'Sesuai laporan' }],
    };
    const [, approver] = buildSignatures(report);

    expect(approver).toMatchObject({
      name: 'Budi',
      role: 'Chief Finance',
      state: 'signed',
      signedAt: '2026-10-22T04:30:00.000Z',
      note: 'Sesuai laporan',
    });
  });

  test('several levels each get a block, named by the level', () => {
    const report = {
      ...base,
      approvalPlan: [
        { name: 'Building Manager', roles: [{ role: 'role-bm', name: 'Building Manager' }] },
        { name: 'Chief Finance', roles: [{ role: 'role-cf', name: 'Chief Finance' }] },
      ],
      approvals: [{ level: 0, role: 'role-bm', by: person('Sari'), at: '2026-10-22T01:00:00.000Z' }],
    };
    const blocks = buildSignatures(report);

    expect(blocks.map((b) => b.title)).toEqual([
      'Dibuat oleh',
      'Disetujui oleh (Building Manager)',
      'Disetujui oleh (Chief Finance)',
    ]);
    expect(blocks.map((b) => b.state)).toEqual(['signed', 'signed', 'waiting']);
  });

  test('a rejected report shows the maker and who rejected it, with the reason', () => {
    const blocks = buildSignatures({
      ...base,
      status: 'REJECTED',
      rejectedBy: person('Budi'),
      rejectedAt: '2026-10-22T05:00:00.000Z',
      rejectionReason: 'Bukti kurang',
    });

    expect(blocks).toHaveLength(2);
    expect(blocks[1]).toMatchObject({ title: 'Ditolak oleh', name: 'Budi', state: 'rejected', note: 'Bukti kurang' });
  });

  test('the signature a person uploaded comes with the block, matched by level and person', () => {
    const report = {
      ...base,
      status: 'APPROVED',
      makerSignature: { id: 'm-maker', filePath: 'uploads/maker.png', mimeType: 'image/png' },
      approvals: [{ level: 0, role: 'role-cf', by: person('Budi'), at: '2026-10-22T04:30:00.000Z' }],
      approvalSignatures: [
        { level: 0, by: 'Other', media: { id: 'm-other', filePath: 'uploads/other.png', mimeType: 'image/png' } },
        { level: 0, by: 'Budi', media: { id: 'm-budi', filePath: 'uploads/budi.png', mimeType: 'image/png' } },
      ],
    };
    const [maker, approver] = buildSignatures(report);

    expect(maker.image).toEqual({ id: 'm-maker', filePath: 'uploads/maker.png', mimeType: 'image/png' });
    expect(approver.image).toEqual({ id: 'm-budi', filePath: 'uploads/budi.png', mimeType: 'image/png' });
  });

  test('a block without an uploaded signature has no image', () => {
    const [maker] = buildSignatures(base);

    expect(maker.image).toBeUndefined();
  });
});
