const {
  formatReportNumber,
  reportBlocker,
  incidentDateProblem,
  typeProblem,
  evidenceProblem,
  approvalDocumentProblem,
  decisionOptions,
} = require('../../../src/modules/assetReport/assetReport.rules');
const { canDecide, recordApproval, submitForApproval } = require('../../../src/modules/approval/approval.engine');

describe('asset report decision', () => {
  const plan = [
    { name: 'Chief Finance', mode: 'ANY', roles: [{ role: 'finance', name: 'Chief Finance' }] },
    { name: 'Building Manager', mode: 'ANY', roles: [{ role: 'building', name: 'Building Manager' }] },
  ];
  const makeReport = () => {
    const report = { createdBy: 'maker', approvals: [] };
    submitForApproval(report, plan);
    return report;
  };
  const superAdmin = {
    id: 'maker',
    accessRole: [{ id: 'sa', isDefault: true, name: 'Super Admin' }],
  };

  test('Super Admin who submitted the BA can approve Chief Finance and Building Manager in order', () => {
    const report = makeReport();
    expect(canDecide(report, superAdmin, decisionOptions(superAdmin))).toBe(true);
    expect(recordApproval(report, superAdmin, undefined, decisionOptions(superAdmin))).toBe(false);
    expect(report.approvals[0].role).toBe('finance');
    expect(canDecide(report, superAdmin, decisionOptions(superAdmin))).toBe(true);
    expect(recordApproval(report, superAdmin, undefined, decisionOptions(superAdmin))).toBe(true);
    expect(report.approvals[1].role).toBe('building');
    expect(report.approvalStage).toBeNull();
  });

  test('ordinary submitter still cannot approve their own BA', () => {
    const actor = { id: 'maker', accessRole: [{ id: 'finance' }] };
    expect(canDecide(makeReport(), actor, decisionOptions(actor))).toBe(false);
  });

  test('ordinary approver cannot approve both levels', () => {
    const report = makeReport();
    const actor = { id: 'approver', accessRole: [{ id: 'finance' }, { id: 'building' }] };
    expect(recordApproval(report, actor, undefined, decisionOptions(actor))).toBe(false);
    expect(canDecide(report, actor, decisionOptions(actor))).toBe(false);
  });

  test('API token cannot approve even though it has unrestricted permissions', () => {
    const actor = { id: 'maker', isApiToken: true, accessRole: [] };
    expect(decisionOptions(actor).segregation).toBe(true);
    expect(canDecide(makeReport(), actor, decisionOptions(actor))).toBe(false);
  });
});

describe('formatReportNumber', () => {
  test('is per month with a four digit running number', () => {
    expect(formatReportNumber('2026', '11', 1)).toBe('BA/ASET/2026/11/0001');
    expect(formatReportNumber('2026', '3', 128)).toBe('BA/ASET/2026/03/0128');
  });
});

describe('reportBlocker', () => {
  test('only an active asset can get a report', () => {
    expect(reportBlocker({ status: 'active' })).toBeNull();
    expect(reportBlocker({ status: 'fully_depreciated' })).toBeNull();
    expect(reportBlocker({ status: 'pending' })).toMatch(/aktif/);
    expect(reportBlocker({ status: 'disposed' })).toMatch(/aktif/);
    expect(reportBlocker(null)).toMatch(/tidak ditemukan/);
  });

  test('one report at a time waits for approval per asset', () => {
    expect(reportBlocker({ status: 'active' }, { hasOpenReport: true })).toMatch(/menunggu persetujuan/);
  });
});

describe('incidentDateProblem', () => {
  test('accepts a date between the acquisition and today', () => {
    expect(incidentDateProblem('2026-11-16', '2026-01-01', '2026-11-16')).toBeNull();
    expect(incidentDateProblem('2026-01-01', '2026-01-01', '2026-11-16')).toBeNull();
  });

  test('rejects the future and a date before the acquisition', () => {
    expect(incidentDateProblem('2026-11-17', '2026-01-01', '2026-11-16')).toMatch(/masa depan/);
    expect(incidentDateProblem('2025-12-31', '2026-01-01', '2026-11-16')).toMatch(/sebelum tanggal perolehan/);
  });
});

describe('typeProblem', () => {
  test('a sale needs a price, and any amount received needs its account', () => {
    expect(typeProblem('sold', { proceedsAmount: 0 })).toMatch(/Harga jual/);
    expect(typeProblem('sold', { proceedsAmount: 5000000, proceedsAccount: null })).toMatch(/Akun penerimaan/);
    expect(typeProblem('sold', { proceedsAmount: 5000000, proceedsAccount: 'acc1' })).toBeNull();
    expect(typeProblem('damaged', { proceedsAmount: 1000000, proceedsAccount: null })).toMatch(/Akun penerimaan/);
  });

  test('scrapped, damaged and lost need nothing received', () => {
    ['scrapped', 'damaged', 'lost'].forEach((type) => expect(typeProblem(type, {})).toBeNull());
  });

  test('fully depreciated is only for an asset with nothing left to write off', () => {
    expect(typeProblem('fully_depreciated', { bookValue: 0, residualValue: 0 })).toBeNull();
    expect(typeProblem('fully_depreciated', { bookValue: 2000000, residualValue: 2000000 })).toBeNull();
    expect(typeProblem('fully_depreciated', { bookValue: 2500000, residualValue: 2000000 })).toMatch(/belum habis/);
  });
});

describe('evidenceProblem', () => {
  test('a lost asset needs a loss report', () => {
    expect(evidenceProblem('lost', 0)).toMatch(/laporan kehilangan/);
    expect(evidenceProblem('lost', 2)).toBeNull();
  });

  test('other release types may have supporting evidence', () => {
    ['sold', 'scrapped', 'fully_depreciated', 'damaged'].forEach((type) => {
      expect(evidenceProblem(type, 0)).toBeNull();
      expect(evidenceProblem(type, 1)).toBeNull();
    });
  });
});

describe('approvalDocumentProblem', () => {
  test('generated BA needs the approver signature', () => {
    expect(approvalDocumentProblem('GENERATED')).toMatch(/tanda tangan/);
    expect(approvalDocumentProblem('GENERATED', { hasSignature: true })).toBeNull();
  });

  test('uploaded BA needs verification and no second signature', () => {
    expect(approvalDocumentProblem('UPLOADED')).toMatch(/Periksa/);
    expect(approvalDocumentProblem('UPLOADED', { verifiedDocument: true })).toBeNull();
    expect(approvalDocumentProblem('UPLOADED', { hasSignature: true, verifiedDocument: true })).toMatch(/tidak perlu/);
  });
});
