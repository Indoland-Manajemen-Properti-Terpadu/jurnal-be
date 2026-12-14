const {
  changedTaxAccountIds,
  findForbiddenTaxAccounts,
  forbiddenTaxAccountMessage,
  SUGGESTED_TAX_ACCOUNT_CATEGORIES,
  FORBIDDEN_TAX_ACCOUNT_CATEGORIES,
  TAX_ACCOUNT_TYPES,
  isSuggestedTaxCategory,
} = require('../../../src/modules/tax/tax.rules');

const acc = (id, categoryID) => ({ _id: id, accountNumber: id, name: `Akun ${id}`, category: { categoryID } });

describe('tax.rules', () => {
  describe('changedTaxAccountIds', () => {
    it('returns every account of a new tax', () => {
      expect(changedTaxAccountIds({ salesAccount: 'a', purchaseAccount: 'b' })).toEqual(['a', 'b']);
    });

    it('skips empty and missing accounts', () => {
      expect(changedTaxAccountIds({ salesAccount: '', purchaseAccount: null })).toEqual([]);
      expect(changedTaxAccountIds({ name: 'PPN' })).toEqual([]);
    });

    it('skips accounts that did not change, also when the stored tax is populated', () => {
      const current = { salesAccount: { _id: 'a' }, purchaseAccount: 'b' };
      expect(changedTaxAccountIds({ salesAccount: 'a', purchaseAccount: 'b' }, current)).toEqual([]);
      expect(changedTaxAccountIds({ salesAccount: 'a', purchaseAccount: 'c' }, current)).toEqual(['c']);
    });

    it('returns a shared account once', () => {
      expect(changedTaxAccountIds({ salesAccount: 'a', purchaseAccount: 'a' })).toEqual(['a']);
    });
  });

  describe('findForbiddenTaxAccounts', () => {
    it.each(Object.keys(FORBIDDEN_TAX_ACCOUNT_CATEGORIES))('rejects category %s', (categoryID) => {
      expect(findForbiddenTaxAccounts([acc('x', categoryID)])).toHaveLength(1);
    });

    it.each(['KLL', 'AP', 'ALL', 'ALN', 'AR', 'PSD', 'AT', 'BOP', 'BLN', 'HPP', 'KJP'])(
      'allows category %s',
      (categoryID) => {
        expect(findForbiddenTaxAccounts([acc('x', categoryID)])).toEqual([]);
      }
    );

    it('allows every suggested category', () => {
      const suggested = [
        ...SUGGESTED_TAX_ACCOUNT_CATEGORIES.salesAccount,
        ...SUGGESTED_TAX_ACCOUNT_CATEGORIES.purchaseAccount,
      ];
      expect(findForbiddenTaxAccounts(suggested.map((c) => acc(c, c)))).toEqual([]);
    });

    it('ignores accounts without a category', () => {
      expect(findForbiddenTaxAccounts([{ _id: 'x' }, null])).toEqual([]);
    });
  });

  describe('forbiddenTaxAccountMessage', () => {
    it('is null when every account is allowed', () => {
      expect(forbiddenTaxAccountMessage([acc('2-50006', 'KLL'), acc('1-10407', 'ALL')])).toBeNull();
    });

    it('names the forbidden account and its category', () => {
      const message = forbiddenTaxAccountMessage([acc('1-10001', 'KB'), acc('2-50006', 'KLL')]);
      expect(message).toContain('1-10001 - Akun 1-10001 (Kas & Bank)');
      expect(message).not.toContain('2-50006');
    });
  });

  describe('isSuggestedTaxCategory', () => {
    it('maps every dropdown type to a tax field', () => {
      expect(TAX_ACCOUNT_TYPES).toEqual({
        tax_sales: 'salesAccount',
        tax_purchase: 'purchaseAccount',
        tax_withholding_purchase: 'withholdingPurchaseAccount',
      });
    });

    it('suggests liabilities for sales tax and assets for purchase tax', () => {
      expect(isSuggestedTaxCategory('tax_sales', 'KLL')).toBe(true);
      expect(isSuggestedTaxCategory('tax_sales', 'ALL')).toBe(false);
      expect(isSuggestedTaxCategory('tax_purchase', 'ALL')).toBe(true);
      expect(isSuggestedTaxCategory('tax_purchase', 'BOP')).toBe(false);
      expect(isSuggestedTaxCategory('tax_withholding_purchase', 'AP')).toBe(true);
      expect(isSuggestedTaxCategory('tax_withholding_purchase', 'ALL')).toBe(false);
    });

    it('is false for an unknown type or a missing category', () => {
      expect(isSuggestedTaxCategory('sales', 'KLL')).toBe(false);
      expect(isSuggestedTaxCategory('tax_sales', null)).toBe(false);
    });
  });
});
