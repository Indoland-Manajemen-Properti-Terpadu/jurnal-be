const {
  submitForApproval,
  recordApproval,
  recordRejection,
  assertCanDecide,
  assertDifferentUser,
} = require('../../../src/modules/purchase/purchaseApproval.common');
const { APPROVAL_DOC } = require('../../../src/modules/purchase/purchase.constant');
const { MENU } = require('../../../src/constant/roles');

const user = (id, rights = []) => ({
  id,
  _id: id,
  role: 'user',
  mergedPermissions: rights.map((menuId) => ({ menu: { menuId }, update: true })),
});
const superAdmin = { id: 'root', _id: 'root', role: 'superadmin', mergedPermissions: [] };

const newDoc = (createdBy = 'maker') => {
  const doc = { createdBy, approvals: [] };
  submitForApproval(doc, APPROVAL_DOC.PO);
  return doc;
};

describe('purchase approval', () => {
  test('submitting copies the flow, waits for the first level and clears an earlier rejection', () => {
    const doc = { createdBy: 'maker', approvals: [{ level: 'PO' }], rejectionReason: 'x', rejectedBy: 'u' };
    submitForApproval(doc, APPROVAL_DOC.PO);
    expect(doc.approvalFlow).toEqual(['PO']);
    expect(doc.approvalStage).toBe('PO');
    expect(doc.approvals).toEqual([]);
    expect(doc.rejectionReason).toBeUndefined();
    expect(doc.submittedAt).toBeInstanceOf(Date);
  });

  test('an approver of the document type approves and the document is fully approved', () => {
    const doc = newDoc();
    const isLast = recordApproval(doc, APPROVAL_DOC.PO, user('boss', [MENU.PURCHASE_APPROVAL_PO]), 'ok');
    expect(isLast).toBe(true);
    expect(doc.approvalStage).toBeNull();
    expect(doc.approvals).toHaveLength(1);
    expect(doc.approvals[0]).toMatchObject({ level: 'PO', by: 'boss', note: 'ok' });
  });

  test('a super admin may approve', () => {
    expect(recordApproval(newDoc(), APPROVAL_DOC.PO, superAdmin)).toBe(true);
  });

  test('the permission of another document type does not allow it', () => {
    const doc = newDoc();
    expect(() => assertCanDecide(doc, APPROVAL_DOC.PO, user('boss', [MENU.PURCHASE_APPROVAL_PAY]))).toThrow(
      'menunggu persetujuan PO'
    );
  });

  test('nobody approves a document they made', () => {
    const doc = newDoc('boss');
    expect(() => assertCanDecide(doc, APPROVAL_DOC.PO, user('boss', [MENU.PURCHASE_APPROVAL_PO]))).toThrow('dibuat sendiri');
  });

  test('a person cannot approve a second level of the same document', () => {
    const doc = newDoc();
    doc.approvalFlow = ['PO', 'PAYMENT'];
    const both = user('boss', [MENU.PURCHASE_APPROVAL_PO, MENU.PURCHASE_APPROVAL_PAY]);
    expect(recordApproval(doc, APPROVAL_DOC.PO, both)).toBe(false);
    expect(doc.approvalStage).toBe('PAYMENT');
    expect(() => assertCanDecide(doc, APPROVAL_DOC.PO, both)).toThrow('berbeda');
  });

  test('a rejection stops the approval and keeps the reason', () => {
    const doc = newDoc();
    recordRejection(doc, APPROVAL_DOC.PO, user('boss', [MENU.PURCHASE_APPROVAL_PO]), 'Harga terlalu tinggi');
    expect(doc.approvalStage).toBeNull();
    expect(doc.approvals).toEqual([]);
    expect(doc.rejectionReason).toBe('Harga terlalu tinggi');
    expect(doc.rejectedBy).toBe('boss');
    expect(doc.rejectedAt).toBeInstanceOf(Date);
  });

  describe('high-value level', () => {
    const decider = (id, ...menus) => user(id, menus);

    test('a PO below the limit has one level, a PO at the limit also needs the high-value level', () => {
      const small = { createdBy: 'maker', approvals: [] };
      submitForApproval(small, APPROVAL_DOC.PO, { amount: 999999, highValueLimit: 1000000 });
      expect(small.approvalFlow).toEqual(['PO']);

      const big = { createdBy: 'maker', approvals: [] };
      submitForApproval(big, APPROVAL_DOC.PO, { amount: 1000000, highValueLimit: 1000000 });
      expect(big.approvalFlow).toEqual(['PO', 'HIGH']);
    });

    test('a limit of 0 switches it off', () => {
      const doc = { createdBy: 'maker', approvals: [] };
      submitForApproval(doc, APPROVAL_DOC.PAYMENT, { amount: 999999999, highValueLimit: 0 });
      expect(doc.approvalFlow).toEqual(['PAYMENT']);
    });

    test('the second level needs its own permission and another person', () => {
      const doc = { createdBy: 'maker', approvals: [] };
      submitForApproval(doc, APPROVAL_DOC.PO, { amount: 5000000, highValueLimit: 1000000 });

      const first = decider('a', MENU.PURCHASE_APPROVAL_PO, MENU.PURCHASE_APPROVAL_HIGH);
      expect(recordApproval(doc, APPROVAL_DOC.PO, first)).toBe(false);
      expect(doc.approvalStage).toBe('HIGH');

      // the same person cannot give the second level, and the first level's permission is not enough
      expect(() => assertCanDecide(doc, APPROVAL_DOC.PO, first)).toThrow('berbeda');
      expect(() => assertCanDecide(doc, APPROVAL_DOC.PO, decider('b', MENU.PURCHASE_APPROVAL_PO))).toThrow(
        'persetujuan nominal besar'
      );
      expect(recordApproval(doc, APPROVAL_DOC.PO, decider('b', MENU.PURCHASE_APPROVAL_HIGH))).toBe(true);
    });
  });

  describe('separation of duties', () => {
    test('the maker cannot complete the next step', () => {
      expect(() => assertDifferentUser('maker', user('maker'), 'harus orang lain')).toThrow('harus orang lain');
    });

    test('someone else can', () => {
      expect(() => assertDifferentUser('maker', user('other'), 'harus orang lain')).not.toThrow();
    });
  });

  describe('separation of duties switched off', () => {
    const off = { segregation: false };

    test('the maker may approve their own document', () => {
      const doc = newDoc('boss');
      expect(recordApproval(doc, APPROVAL_DOC.PO, user('boss', [MENU.PURCHASE_APPROVAL_PO]), 'ok', off)).toBe(true);
    });

    test('one person may give both levels of a high-value document', () => {
      const doc = { createdBy: 'maker', approvals: [] };
      submitForApproval(doc, APPROVAL_DOC.PO, { amount: 5000000, highValueLimit: 1000000 });
      const both = user('boss', [MENU.PURCHASE_APPROVAL_PO, MENU.PURCHASE_APPROVAL_HIGH]);
      expect(recordApproval(doc, APPROVAL_DOC.PO, both, undefined, off)).toBe(false);
      expect(recordApproval(doc, APPROVAL_DOC.PO, both, undefined, off)).toBe(true);
    });

    test('the permission of the level is still needed', () => {
      const doc = newDoc('boss');
      expect(() => assertCanDecide(doc, APPROVAL_DOC.PO, user('boss'), off)).toThrow('menunggu persetujuan PO');
    });

    test('verifying, paying and posting by the maker are allowed', () => {
      expect(() => assertDifferentUser('maker', user('maker'), 'harus orang lain', false)).not.toThrow();
    });

    test('it is on when nothing says otherwise', () => {
      expect(() => assertDifferentUser('maker', user('maker'), 'harus orang lain')).toThrow('harus orang lain');
      expect(() => assertCanDecide(newDoc('boss'), APPROVAL_DOC.PO, user('boss', [MENU.PURCHASE_APPROVAL_PO]))).toThrow(
        'dibuat sendiri'
      );
    });
  });
});
